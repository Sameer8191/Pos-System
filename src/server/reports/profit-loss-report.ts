import "server-only";

import { db } from "../prisma/db";
import { fromMilli, paiseForQuantity } from "../utils/decimal";
import type { ReportFilters } from "./report-utils";
import { validateReportFilters } from "./report-utils";
import { getSaleReturnLineTotals } from "./sale-return-totals";

export const getProfitLossReport = async (
  tenantId: string,
  filters: ReportFilters = {},
) => {
  await validateReportFilters(tenantId, filters);

  let saleQuery = db.orm.public.Sale.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
  });
  let expenseQuery = db.orm.public.Expense.where({
    tenantId,
    deletedAt: null,
    ...(filters.storeId && { storeId: filters.storeId }),
  });
  if (filters.from) {
    saleQuery = saleQuery.where((sale) => sale.createdAt.gte(filters.from!));
    expenseQuery = expenseQuery.where((expense) => expense.spentAt.gte(filters.from!));
  }
  if (filters.to) {
    saleQuery = saleQuery.where((sale) => sale.createdAt.lte(filters.to!));
    expenseQuery = expenseQuery.where((expense) => expense.spentAt.lte(filters.to!));
  }

  const [allSales, expenses] = await Promise.all([saleQuery.all(), expenseQuery.all()]);
  const sales = allSales.filter((sale) =>
    ["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED"].includes(String(sale.status)),
  );
  const saleIds = sales.map((sale) => sale.id);
  let returnQuery = db.orm.public.SaleReturn.where({ tenantId, ...(filters.storeId && { storeId: filters.storeId }) });
  if (filters.from) returnQuery = returnQuery.where((row) => row.createdAt.gte(filters.from!));
  if (filters.to) returnQuery = returnQuery.where((row) => row.createdAt.lte(filters.to!));
  const returns = await returnQuery.all();
  let legacyReturnQuery = db.orm.public.AuditLog.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
    action: "sale.return",
    entityType: "SaleReturn",
  });
  if (filters.from) legacyReturnQuery = legacyReturnQuery.where((row) => row.createdAt.gte(filters.from!));
  if (filters.to) legacyReturnQuery = legacyReturnQuery.where((row) => row.createdAt.lte(filters.to!));
  const legacyReturns = await legacyReturnQuery.all();
  const returnedSaleIds = [
    ...returns.map((item) => item.saleId),
    ...legacyReturns.flatMap((row) => row.entityId ? [row.entityId] : []),
  ];
  const allSaleIds = [...new Set([...saleIds, ...returnedSaleIds])];
  const lines = allSaleIds.length
    ? await db.orm.public.SaleLine.where({ tenantId })
      .where((line) => line.saleId.in(allSaleIds)).all()
    : [];
  const returnTotals = await getSaleReturnLineTotals(tenantId, allSaleIds, lines, filters.storeId, filters);

  let estimatedCostOfGoods = 0;
  let uncostedLineCount = 0;
  const periodSaleIds = new Set(saleIds);
  for (const line of lines) {
    const purchasePrice = line.purchaseCost;
    const isPeriodSale = periodSaleIds.has(line.saleId);
    if (purchasePrice === null || purchasePrice === undefined) {
      if (isPeriodSale) uncostedLineCount++;
      continue;
    }
    const soldCost = isPeriodSale ? paiseForQuantity(purchasePrice, line.quantity) : 0n;
    const returnedMilli = returnTotals.get(line.id)?.quantityMilli ?? 0n;
    const returnedCost = returnedMilli > 0n ? paiseForQuantity(purchasePrice, fromMilli(returnedMilli)) : 0n;
    const netCost = soldCost - returnedCost;
    if (netCost > BigInt(Number.MAX_SAFE_INTEGER) || netCost < BigInt(Number.MIN_SAFE_INTEGER)) {
      throw new Error("Estimated cost of goods sold exceeds the supported range");
    }
    estimatedCostOfGoods += Number(netCost);
  }

  const grossNetSales = sales.reduce((sum, sale) => sum + sale.total - sale.taxTotal, 0);
  const returnedNetSales = lines.reduce((sum, line) => sum + (returnTotals.get(line.id)?.amount ?? 0) - (returnTotals.get(line.id)?.taxAmount ?? 0), 0);
  const netSales = grossNetSales - returnedNetSales;
  const expenseTotal = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  return {
    filters,
    summary: {
      netSales,
      taxCollected: sales.reduce((sum, sale) => sum + sale.taxTotal, 0) - lines.reduce((sum, line) => sum + (returnTotals.get(line.id)?.taxAmount ?? 0), 0),
      estimatedCostOfGoods,
      operatingExpenses: expenseTotal,
      estimatedGrossProfit: netSales - estimatedCostOfGoods,
      estimatedNetProfit: netSales - estimatedCostOfGoods - expenseTotal,
      saleCount: sales.length,
      expenseCount: expenses.length,
      uncostedSalesLineCount: uncostedLineCount,
    },
    costBasis: "Sale-time purchase cost snapshot; legacy lines without a cost snapshot are excluded and counted as uncosted.",
  };
};
