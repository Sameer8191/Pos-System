import "server-only";

import { db } from "../prisma/db";
import { findPaymentsBySaleId } from "../repositories/payment.repo";
import AppError from "../utils/error";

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

  const [items, payments, store] = await Promise.all([
    db.orm.public.SaleLine.where({ saleId, tenantId }).all(),
    findPaymentsBySaleId(saleId, tenantId, storeId),
    db.orm.public.Store.where({ id: storeId, tenantId }).first(),
  ]);
  if (!store) throw new AppError("Store not found", 404);

  return {
    sale,
    store,
    items,
    payments: payments.filter((payment) => payment.status === "COMPLETED"),
    balanceDue: Math.max(0, sale.total - sale.amountPaid),
    changeDue: payments.reduce(
      (change, payment) =>
        change + Math.max(0, (payment.tendered ?? payment.amount) - payment.amount),
      0,
    ),
  };
};
