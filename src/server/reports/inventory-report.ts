import "server-only";

import { db } from "../prisma/db";
import { fromMilli, toMilli } from "../utils/decimal";
import type { ReportFilters } from "./report-utils";
import { validateReportFilters } from "./report-utils";

export const getInventoryReport = async (
  tenantId: string,
  filters: ReportFilters = {},
) => {
  await validateReportFilters(tenantId, filters);

  const balanceQuery = db.orm.public.InventoryBalance.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
  });
  let ledgerQuery = db.orm.public.StockLedger.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
  });
  if (filters.from)
    ledgerQuery = ledgerQuery.where((row) => row.occurredAt.gte(filters.from!));
  if (filters.to)
    ledgerQuery = ledgerQuery.where((row) => row.occurredAt.lte(filters.to!));

  const [balances, entries] = await Promise.all([
    balanceQuery.all(),
    ledgerQuery.all(),
  ]);
  const productIds = [...new Set(balances.map((balance) => balance.productId))];
  const products = productIds.length
    ? await db.orm.public.Product.where({ tenantId })
        .where((product) => product.id.in(productIds))
        .all()
    : [];
  const productMap = new Map(products.map((product) => [product.id, product]));

  const rows = balances
    .map((balance) => {
      const product = productMap.get(balance.productId);
      const reorderMilli =
        balance.reorderLevel === null ? null : toMilli(balance.reorderLevel);
      const onHandMilli = toMilli(balance.onHand);
      return {
        storeId: balance.storeId,
        productId: balance.productId,
        productName: product?.name ?? "Unknown product",
        sku: product?.sku ?? "",
        onHand: balance.onHand,
        reorderLevel: balance.reorderLevel,
        isLow: reorderMilli !== null && onHandMilli <= reorderMilli,
        estimatedStockValue:
          product?.purchasePrice === null ||
          product?.purchasePrice === undefined
            ? null
            : Number(
                (BigInt(product.purchasePrice) * onHandMilli + 500n) / 1000n,
              ),
      };
    })
    .sort((a, b) => a.productName.localeCompare(b.productName));

  const byReason = new Map<
    string,
    { entries: number; quantityMilli: bigint }
  >();
  for (const entry of entries) {
    const reason = byReason.get(entry.reason) ?? {
      entries: 0,
      quantityMilli: 0n,
    };
    reason.entries++;
    reason.quantityMilli += toMilli(entry.quantityDelta);
    byReason.set(entry.reason, reason);
  }

  return {
    filters,
    summary: {
      productStoreCount: rows.length,
      lowStockCount: rows.filter((row) => row.isLow).length,
      inventoryValue: rows.reduce(
        (sum, row) => sum + (row.estimatedStockValue ?? 0),
        0,
      ),
      productsWithoutCost: rows.filter(
        (row) => row.estimatedStockValue === null,
      ).length,
      movementCount: entries.length,
    },
    stock: rows,
    movementsByReason: [...byReason].map(([reason, values]) => ({
      reason,
      entries: values.entries,
      netQuantity: fromMilli(values.quantityMilli),
    })),
  };
};
