import "server-only";

import { db } from "../prisma/db";
import { paiseForQuantity } from "../utils/decimal";
import type { ReportFilters } from "./report-utils";
import { validateReportFilters } from "./report-utils";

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
    sale.status === "COMPLETED" || sale.status === "PARTIALLY_REFUNDED",
  );
  const saleIds = sales.map((sale) => sale.id);
  const lines = saleIds.length
    ? await db.orm.public.SaleLine.where({ tenantId })
      .where((line) => line.saleId.in(saleIds)).all()
    : [];
  const productIds = [...new Set(lines.map((line) => line.productId))];
  const products = productIds.length
    ? await db.orm.public.Product.where({ tenantId })
      .where((product) => product.id.in(productIds)).all()
    : [];
  const purchasePriceByProduct = new Map(products.map((product) => [product.id, product.purchasePrice]));

  let estimatedCostOfGoods = 0;
  let uncostedLineCount = 0;
  for (const line of lines) {
    const purchasePrice = purchasePriceByProduct.get(line.productId);
    if (purchasePrice === null || purchasePrice === undefined) {
      uncostedLineCount++;
      continue;
    }
    const cost = paiseForQuantity(purchasePrice, line.quantity);
    if (cost > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("Estimated cost of goods sold exceeds the supported range");
    }
    estimatedCostOfGoods += Number(cost);
  }

  const netSales = sales.reduce((sum, sale) => sum + sale.total - sale.taxTotal, 0);
  const expenseTotal = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  return {
    filters,
    summary: {
      netSales,
      taxCollected: sales.reduce((sum, sale) => sum + sale.taxTotal, 0),
      estimatedCostOfGoods,
      operatingExpenses: expenseTotal,
      estimatedGrossProfit: netSales - estimatedCostOfGoods,
      estimatedNetProfit: netSales - estimatedCostOfGoods - expenseTotal,
      saleCount: sales.length,
      expenseCount: expenses.length,
      uncostedSalesLineCount: uncostedLineCount,
    },
    costBasis: "Current product purchase price; historical sale cost is not stored.",
  };
};
