import "server-only";

import { db } from "../../prisma/db";
import {
  createCustomerLedgerEntry,
  findCustomerLedgerEntries,
  findCustomerLedgerEntryByClientRef,
  findCustomerLedgerEntryById,
} from "../../repositories/sales/customer-ledger.repo";
import { findActiveStoreByIdForTenant } from "../../repositories/core/store.repo";
import type {
  CustomerLedgerQueryInput,
  RecordCustomerPaymentInput,
} from "../../validators/sales/customer-ledger.schema";
import AppError from "../../utils/error";
import { withDbErrors } from "../../utils/prisma-error";
import { withDbRetry } from "../../utils/db-retry";
import { lockOpenShiftByStore } from "../../repositories/operations/shift.repo";
import { createPayment as createPaymentRecord, updateSaleAmountPaid } from "../../repositories/sales/payment.repo";
import { getOutstandingBalanceAfterReturns, getReturnCredits } from "./payment.service";

const assertStore = async (storeId: string, tenantId: string) => {
  if (!(await findActiveStoreByIdForTenant(storeId, tenantId))) {
    throw new AppError("Store not found", 404);
  }
};

const assertCustomer = async (customerId: string, tenantId: string) => {
  const customer = await db.orm.public.Customer.where({
    id: customerId,
    tenantId,
    deletedAt: null,
  }).first();
  if (!customer) throw new AppError("Customer not found", 404);
  return customer;
};

export const getCustomerLedgerEntry = async (id: string, tenantId: string) => {
  const entry = await findCustomerLedgerEntryById(tenantId, id);
  if (!entry) throw new AppError("Customer ledger entry not found", 404);
  return entry;
};

export const listCustomerLedger = async (
  tenantId: string,
  query: Partial<CustomerLedgerQueryInput> = {},
) => {
  if (query.storeId) await assertStore(query.storeId, tenantId);
  if (query.customerId) await assertCustomer(query.customerId, tenantId);
  return findCustomerLedgerEntries(tenantId, query);
};

export const recordCustomerPayment = async (
  data: RecordCustomerPaymentInput,
  tenantId: string,
  actorId: string,
) => {
  await assertStore(data.storeId, tenantId);
  await assertCustomer(data.customerId, tenantId);

  return withDbErrors(() =>
    withDbRetry(() =>
      db.transaction(
        async (tx) => {
          const existing = await findCustomerLedgerEntryByClientRef(
            tenantId,
            data.clientRef,
            tx,
          );
          if (existing) {
            const matches =
              existing.storeId === data.storeId &&
              existing.customerId === data.customerId &&
              existing.actorId === actorId &&
              existing.amount === -data.amount &&
              existing.note === `${data.method}${data.note ? `: ${data.note}` : ""}`;
            if (!matches) {
              throw new AppError(
                "Payment reference has already been used",
                409,
              );
            }
            return existing;
          }

          const shift = data.method === "CASH"
            ? await lockOpenShiftByStore(tenantId, data.storeId, tx)
            : null;
          if (data.method === "CASH" && !shift) {
            throw new AppError("An open shift is required for cash collections", 409);
          }
          const entry = await createCustomerLedgerEntry(
            {
              tenantId,
              storeId: data.storeId,
              customerId: data.customerId,
              actorId,
              amount: -data.amount,
              sourceType: "CUSTOMER_PAYMENT",
              sourceId: data.clientRef,
              clientRef: data.clientRef,
              note: `${data.method}${data.note ? `: ${data.note}` : ""}`,
            },
            tx,
          );
          let remaining = data.amount;
          const unpaidSales = await tx.orm.public.Sale.where({
            tenantId,
            storeId: data.storeId,
            customerId: data.customerId,
          }).orderBy([
            (sale) => sale.createdAt.asc(),
            (sale) => sale.id.asc(),
          ]).all();
          const payableSales = unpaidSales.filter(
            (sale) => sale.status === "COMPLETED" || sale.status === "PARTIALLY_REFUNDED",
          );
          const returnCredits = await getReturnCredits(
            payableSales.map((sale) => sale.id),
            tenantId,
            data.storeId,
            tx,
          );
          for (const sale of unpaidSales) {
            if (remaining <= 0) break;
            if (sale.status !== "COMPLETED" && sale.status !== "PARTIALLY_REFUNDED") continue;
            const outstanding = getOutstandingBalanceAfterReturns(sale, returnCredits.get(sale.id) ?? 0);
            if (outstanding <= 0) continue;
            const applied = Math.min(remaining, outstanding);
            const updated = await updateSaleAmountPaid(
              sale.id,
              tenantId,
              data.storeId,
              sale.amountPaid,
              sale.amountPaid + applied,
              tx,
            );
            if (!updated) throw new AppError("Customer balance changed concurrently", 409);
            await createPaymentRecord({
              clientId: `customer-payment:${entry.id}:${sale.id}`,
              saleId: sale.id,
              storeId: data.storeId,
              method: data.method,
              amount: applied,
              tendered: data.method === "CASH" ? applied : undefined,
              reference: data.clientRef,
            }, tenantId, data.storeId, undefined, tx);
            remaining -= applied;
          }
          if (data.method === "CASH") {
            await tx.orm.public.CashTransaction.create({
              tenantId, storeId: data.storeId, actorId, shiftId: shift!.id,
              amount: data.amount, method: "CASH", sourceType: "CUSTOMER_PAYMENT",
              sourceId: entry.id, idempotencyKey: `customer-payment:${data.clientRef}:cash`,
              note: data.note ?? "Customer payment received",
            });
          }
          await tx.orm.public.AuditLog.create({
            tenantId,
            storeId: data.storeId,
            userId: actorId,
            deviceId: null,
            action: "customer.payment_recorded",
            entityType: "CustomerLedgerEntry",
            entityId: entry.id,
            idempotencyKey: data.clientRef,
            metadata: { customerId: data.customerId, amount: data.amount, method: data.method },
            ipAddress: null,
          });
          return entry;
        },
        { isolationLevel: "Serializable" },
      ),
    ),
  );
};
