import "server-only";

import { db } from "../../prisma/db";
import { findPaymentsBySaleId } from "../../repositories/sales/payment.repo";
import { findAuditLogs } from "../../repositories/core/audit-log.repo";
import AppError from "../../utils/error";

/** Load the immutable sale snapshots and payment history used to print a receipt. */
export const getReceipt = async (
  saleId: string,
  tenantId: string,
  storeId: string,
) => {
  const sale = await db.orm.public.Sale.where({
    id: saleId,
    tenantId,
    storeId,
  }).first();
  if (!sale) throw new AppError("Sale not found", 404);

  const [items, payments, store, returnAuditLogs, persistedReturns] = await Promise.all([
    db.orm.public.SaleLine.where({ saleId, tenantId }).all(),
    findPaymentsBySaleId(saleId, tenantId, storeId),
    db.orm.public.Store.where({ id: storeId, tenantId }).first(),
    findAuditLogs(tenantId, {
      storeId,
      entityType: "SaleReturn",
      entityId: saleId,
      action: "sale.return",
    }),
    db.orm.public.SaleReturn.where({ tenantId, storeId, saleId }).all(),
  ]);
  if (!store) throw new AppError("Store not found", 404);
  const persistedClients = new Set(persistedReturns.map((item) => item.clientId));
  const legacyReturnAuditLogs = returnAuditLogs.filter((row) => {
    const metadata = row.metadata as { clientId?: string } | null;
    return !metadata?.clientId || !persistedClients.has(metadata.clientId);
  });
  const refundedAmount = persistedReturns.reduce((sum, item) => sum + item.refundAmount, 0) + legacyReturnAuditLogs.reduce((sum, row) => {
    const metadata = row.metadata as { refundAmount?: number } | null;
    return sum + (metadata?.refundAmount ?? 0);
  }, 0);

  const cashRefunded = persistedReturns.reduce((sum, item) => sum + item.cashRefundAmount, 0) + legacyReturnAuditLogs.reduce((sum, row) => {
    const metadata = row.metadata as { cashRefundAmount?: number } | null;
    return sum + (metadata?.cashRefundAmount ?? 0);
  }, 0);

  const completedPayments = payments.filter((payment) => payment.status === "COMPLETED");
  return {
    sale,
    store,
    items,
    payments: completedPayments,
    refundedAmount,
    balanceDue: sale.status === "VOID" ? 0 : Math.max(
      0,
      sale.total - sale.amountPaid - (refundedAmount - cashRefunded),
    ),
    changeDue: completedPayments.reduce(
      (change, payment) =>
        change + Math.max(0, (payment.tendered ?? payment.amount) - payment.amount),
      0,
    ),
  };
};
