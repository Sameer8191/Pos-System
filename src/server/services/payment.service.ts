import "server-only";

import { db } from "../prisma/db";
import {
  createPayment as createPaymentRecord,
  findPaymentByClientId,
  findPaymentById,
  findPaymentsBySaleId,
  findSaleForPayment,
  updateSaleAmountPaid,
} from "../repositories/payment.repo";
import type { CreatePaymentInput } from "../validators/sales/payment.schema";
import AppError from "../utils/error";

// Adjust to your real Sale status enum.
const NON_PAYABLE_SALE_STATUSES = new Set(["DRAFT", "VOIDED", "CANCELLED", "REFUNDED"]);

// Postgres: 40001 serialization failure, 40P01 deadlock, 23505 unique violation
// (a concurrent request with the same clientId won; retry returns its row).
// Prisma-style codes included in case your driver wraps errors that way.
const RETRYABLE_CODES = new Set(["40001", "40P01", "23505", "P2034", "P2002"]);

const errorCode = (error: unknown): string | undefined => {
  const e = error as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = e?.code ?? e?.cause?.code;
  return typeof code === "string" ? code : undefined;
};

const withRetry = async <T>(fn: () => Promise<T>, attempts = 3): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const code = errorCode(error);
      const retryable = code !== undefined && RETRYABLE_CODES.has(code);
      if (!retryable || attempt >= attempts) throw error;
      await new Promise((r) => setTimeout(r, 25 * attempt + Math.random() * 25));
    }
  }
};

export const getPayment = async (id: string, tenantId: string, storeId: string) => {
  const payment = await findPaymentById(id, tenantId, storeId);
  if (!payment) throw new AppError("Payment not found", 404);
  return payment;
};

export const getPaymentsBySaleId = async (
  saleId: string,
  tenantId: string,
  storeId: string,
) => {
  const sale = await findSaleForPayment(saleId, tenantId, storeId);
  if (!sale) throw new AppError("Sale not found", 404);
  return findPaymentsBySaleId(saleId, tenantId, storeId);
};

/** Record a tender against an existing sale. Amounts are integer paise. */
export const createPayment = async (
  data: CreatePaymentInput,
  tenantId: string,
  storeId: string,
  actorId: string,
  terminalId?: string,
) =>
  withRetry(() =>
    db.transaction(
      async (tx) => {
        const existing = await findPaymentByClientId(data.clientId, tx);
        if (existing) {
          // clientId is globally unique, so ownership must be checked here.
          // Same generic 409 for "other tenant" and "different payload" so
          // nothing leaks about IDs used elsewhere.
          const matches =
            existing.tenantId === tenantId &&
            existing.storeId === storeId &&
            existing.saleId === data.saleId &&
            existing.method === data.method &&
            existing.amount === data.amount &&
            existing.tendered === (data.tendered ?? null) &&
            existing.reference === (data.reference ?? "");
          if (!matches) {
            throw new AppError("Payment client ID has already been used", 409);
          }
          return existing;
        }

        const sale = await findSaleForPayment(data.saleId, tenantId, storeId, tx);
        if (!sale) throw new AppError("Sale not found", 404);

        if (NON_PAYABLE_SALE_STATUSES.has(String(sale.status))) {
          throw new AppError("Cannot take payment on this sale", 409);
        }

        const remaining = sale.total - sale.amountPaid;
        if (remaining <= 0) throw new AppError("Sale is already fully paid", 409);
        if (data.amount > remaining) {
          throw new AppError("Payment amount exceeds the outstanding balance", 400);
        }

        // Compare-and-set: fails if amountPaid changed since we read it.
        const updated = await updateSaleAmountPaid(
          sale.id,
          tenantId,
          storeId,
          sale.amountPaid,
          sale.amountPaid + data.amount,
          tx,
        );
        if (!updated) {
          throw new AppError("Sale was modified concurrently, please retry", 409);
        }

        const payment = await createPaymentRecord(data, tenantId, storeId, terminalId, tx);
        if (sale.customerId) {
          await tx.orm.public.CustomerLedgerEntry.create({
            tenantId,
            storeId,
            customerId: sale.customerId,
            actorId,
            amount: -data.amount,
            sourceType: "PAYMENT",
            sourceId: payment.id,
            clientRef: `payment:${payment.id}:customer-ledger`,
            note: "Payment received",
          });
        }
        if (data.method === "CASH") {
          await tx.orm.public.CashTransaction.create({
            tenantId,
            storeId,
            actorId,
            amount: data.amount,
            method: "CASH",
            sourceType: "PAYMENT",
            sourceId: payment.id,
            idempotencyKey: `payment:${payment.id}:cash-receipt`,
            note: "Cash payment received",
          });
        }
        await tx.orm.public.AuditLog.create({
          tenantId,
          storeId,
          userId: actorId,
          deviceId: null,
          action: "payment.created",
          entityType: "Payment",
          entityId: payment.id,
          idempotencyKey: data.clientId,
          metadata: {
            saleId: data.saleId,
            method: data.method,
            amount: data.amount,
            reference: data.reference ?? "",
          },
          ipAddress: null,
        });
        return payment;
      },
      { isolationLevel: "Serializable" },
    ),
  );
