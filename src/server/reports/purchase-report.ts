import "server-only";

import { db } from "../prisma/db";
import type { ReportFilters } from "./report-utils";
import { validateReportFilters } from "./report-utils";

export const getPurchaseReport = async (
  tenantId: string,
  filters: ReportFilters = {},
) => {
  await validateReportFilters(tenantId, filters);

  let query = db.orm.public.Purchase.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
  });
  if (filters.from) query = query.where((purchase) => purchase.createdAt.gte(filters.from!));
  if (filters.to) query = query.where((purchase) => purchase.createdAt.lte(filters.to!));
  const purchases = await query.all();
  let returnQuery = db.orm.public.PurchaseReturn.where({ tenantId });
  if (filters.from) returnQuery = returnQuery.where((row) => row.createdAt.gte(filters.from!));
  if (filters.to) returnQuery = returnQuery.where((row) => row.createdAt.lte(filters.to!));
  let returns = await returnQuery.all();
  if (filters.storeId && returns.length) {
    const returnPurchaseIds = [...new Set(returns.map((row) => row.purchaseId))];
    const scoped = await db.orm.public.Purchase.where({ tenantId, storeId: filters.storeId })
      .where((purchase) => purchase.id.in(returnPurchaseIds)).all();
    const allowedIds = new Set(scoped.map((purchase) => purchase.id));
    returns = returns.filter((row) => allowedIds.has(row.purchaseId));
  }
  const returnLines = returns.length
    ? await db.orm.public.PurchaseReturnLine.where({ tenantId })
      .where((line) => line.purchaseReturnId.in(returns.map((row) => row.id))).all()
    : [];
  const returnTotalByPurchase = new Map<string, number>();
  for (const returned of returns) {
    const total = returnLines.filter((line) => line.purchaseReturnId === returned.id)
      .reduce((sum, line) => sum + line.lineTotal, 0);
    returnTotalByPurchase.set(returned.purchaseId, (returnTotalByPurchase.get(returned.purchaseId) ?? 0) + total);
  }
  const returnPurchaseIds = [...new Set(returns.map((row) => row.purchaseId))];
  const returnPurchases = returnPurchaseIds.length
    ? await db.orm.public.Purchase.where({ tenantId }).where((row) => row.id.in(returnPurchaseIds)).all()
    : [];
  const returnSupplierByPurchase = new Map(returnPurchases.map((purchase) => [purchase.id, purchase.supplierId]));

  const statuses = new Map<string, { count: number; total: number; paid: number }>();
  const suppliers = new Map<string, { supplierId: string | null; count: number; total: number; paid: number }>();
  for (const purchase of purchases) {
    const status = statuses.get(purchase.status) ?? { count: 0, total: 0, paid: 0 };
    status.count++;
    status.total += purchase.total;
    status.paid += purchase.amountPaid;
    statuses.set(purchase.status, status);

    if (purchase.status !== "CANCELLED" && purchase.status !== "DRAFT") {
      const supplierId = purchase.supplierId ?? null;
      const supplier = suppliers.get(supplierId ?? "unassigned") ?? { supplierId, count: 0, total: 0, paid: 0 };
      supplier.count++;
      supplier.total += purchase.total;
      supplier.paid += purchase.amountPaid;
      suppliers.set(supplierId ?? "unassigned", supplier);
    }
  }
  for (const [purchaseId, amount] of returnTotalByPurchase) {
    const purchase = purchases.find((row) => row.id === purchaseId);
    if (!purchase || purchase.status === "CANCELLED" || purchase.status === "DRAFT") continue;
    const supplierId = returnSupplierByPurchase.get(purchaseId) ?? null;
    const supplier = suppliers.get(supplierId ?? "unassigned") ?? { supplierId, count: 0, total: 0, paid: 0 };
    supplier.total -= amount;
    suppliers.set(supplierId ?? "unassigned", supplier);
  }

  const activePurchases = purchases.filter((purchase) => purchase.status !== "CANCELLED" && purchase.status !== "DRAFT");
  const activePurchaseIds = new Set(activePurchases.map((purchase) => purchase.id));
  const returnedTotal = [...returnTotalByPurchase]
    .filter(([purchaseId]) => activePurchaseIds.has(purchaseId))
    .reduce((sum, [, amount]) => sum + amount, 0);
  return {
    filters,
    summary: {
      purchaseCount: purchases.length,
      orderedTotal: activePurchases.reduce((sum, purchase) => sum + purchase.total, 0),
      subtotal: activePurchases.reduce((sum, purchase) => sum + purchase.subtotal, 0),
      taxTotal: activePurchases.reduce((sum, purchase) => sum + purchase.taxTotal, 0),
      discountTotal: activePurchases.reduce((sum, purchase) => sum + purchase.discount, 0),
      amountPaid: activePurchases.reduce((sum, purchase) => sum + purchase.amountPaid, 0),
      purchaseReturns: returnedTotal,
      outstanding: activePurchases.reduce((sum, purchase) => sum + purchase.total - purchase.amountPaid - (returnTotalByPurchase.get(purchase.id) ?? 0), 0),
      receivedCount: activePurchases.filter((purchase) => purchase.status === "RECEIVED").length,
    },
    byStatus: [...statuses].map(([status, values]) => ({ status, ...values })),
    bySupplier: [...suppliers.values()].sort((a, b) => b.total - a.total),
  };
};
