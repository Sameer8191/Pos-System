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

  const statuses = new Map<string, { count: number; total: number; paid: number }>();
  const suppliers = new Map<string, { supplierId: string | null; count: number; total: number; paid: number }>();
  for (const purchase of purchases) {
    const status = statuses.get(purchase.status) ?? { count: 0, total: 0, paid: 0 };
    status.count++;
    status.total += purchase.total;
    status.paid += purchase.amountPaid;
    statuses.set(purchase.status, status);

    const supplierId = purchase.supplierId ?? null;
    const supplier = suppliers.get(supplierId ?? "unassigned") ?? {
      supplierId,
      count: 0,
      total: 0,
      paid: 0,
    };
    supplier.count++;
    supplier.total += purchase.total;
    supplier.paid += purchase.amountPaid;
    suppliers.set(supplierId ?? "unassigned", supplier);
  }

  const activePurchases = purchases.filter((purchase) => purchase.status !== "CANCELLED");
  return {
    filters,
    summary: {
      purchaseCount: purchases.length,
      orderedTotal: activePurchases.reduce((sum, purchase) => sum + purchase.total, 0),
      subtotal: activePurchases.reduce((sum, purchase) => sum + purchase.subtotal, 0),
      taxTotal: activePurchases.reduce((sum, purchase) => sum + purchase.taxTotal, 0),
      discountTotal: activePurchases.reduce((sum, purchase) => sum + purchase.discount, 0),
      amountPaid: activePurchases.reduce((sum, purchase) => sum + purchase.amountPaid, 0),
      outstanding: activePurchases.reduce((sum, purchase) => sum + purchase.total - purchase.amountPaid, 0),
      receivedCount: activePurchases.filter((purchase) => purchase.status === "RECEIVED").length,
    },
    byStatus: [...statuses].map(([status, values]) => ({ status, ...values })),
    bySupplier: [...suppliers.values()].sort((a, b) => b.total - a.total),
  };
};
