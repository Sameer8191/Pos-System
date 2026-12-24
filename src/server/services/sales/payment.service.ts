import "server-only";

import { db, type Tx } from "../../prisma/db";
import {
  createPayment as createPaymentRecord,
  findPaymentByClientId,
  findPaymentById,
  findPaymentsBySaleId,
  findSaleForPayment,
  updateSaleAmountPaid,
} from "../../repositories/sales/payment.repo";
import type { CreatePaymentInput } from "../../validators/sales/payment.schema";
import AppError from "../../utils/error";
import { withDbRetry } from "../../utils/db-retry";
import { lockOpenShiftByStore } from "../../repositories/operations/shift.repo";

const PAYABLE_SALE_STATUSES = new Set(["COMPLETED", "PARTIALLY_REFUNDED"]);

const getReturnCredit = async (
  saleId: string,
  tenantId: string,
  storeId: string,
  tx: Tx,
) => {
  const returns = await tx.orm.public.SaleReturn.where({
    tenantId,
    storeId,
    saleId,
  }).all();
  const returnIds = new Set(returns.map((item) => item.clientId));
  const legacyAuditRows = await tx.orm.public.AuditLog.where({
    tenantId,
    storeId,
    entityType: "SaleReturn",
    entityId: saleId,
    action: "sale.return",
  }).all();
  const legacyCredit = legacyAuditRows.reduce((total, row) => {
    const metadata = row.metadata as {
      clientId?: string;
      refundAmount?: number;
      cashRefundAmount?: number;
    } | null;
    if (metadata?.clientId && returnIds.has(metadata.clientId)) return total;
    return total + Math.max(
      0,
      (metadata?.refundAmount ?? 0) - (metadata?.cashRefundAmount ?? 0),
    );
  }, 0);
  return legacyCredit + returns.reduce(
    (total, item) => total + item.refundAmount - item.cashRefundAmount,
    0,
  );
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
  withDbRetry(() =>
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

        const shift = await lockOpenShiftByStore(tenantId, storeId, tx);
        if (!shift) throw new AppError("An open shift is required to process payments", 409);

        const sale = await findSaleForPayment(data.saleId, tenantId, storeId, tx);
        if (!sale) throw new AppError("Sale not found", 404);

        if (!PAYABLE_SALE_STATUSES.has(String(sale.status))) {
          throw new AppError("Cannot take payment on this sale", 409);
        }

        const returnCredit = await getReturnCredit(
          sale.id,
          tenantId,
          storeId,
          tx,
        );
        const remaining = sale.total - sale.amountPaid - returnCredit;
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
            shiftId: shift.id,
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
        await tx.orm.public.SyncChange.create({
          tenantId,
          storeId,
          entityType: "PAYMENT",
          entityId: payment.id,
          operation: "APPEND",
          payload: {
            id: payment.id,
            saleId: payment.saleId,
            method: payment.method,
            amount: payment.amount,
            tendered: payment.tendered,
            reference: payment.reference,
            createdAt: payment.createdAt.toISOString(),
          },
        });
        return payment;
      },
      { isolationLevel: "Serializable" },
    ),
  );
