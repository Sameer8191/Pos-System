import "server-only";

import { db } from "../prisma/db";
import type { ReportFilters } from "./report-utils";
import { validateReportFilters } from "./report-utils";
import { fromMilli, toMilli } from "../utils/decimal";

export const getSalesReport = async (
  tenantId: string,
  filters: ReportFilters = {},
) => {
  await validateReportFilters(tenantId, filters);

  let query = db.orm.public.Sale.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
  });
  if (filters.from) query = query.where((sale) => sale.createdAt.gte(filters.from!));
  if (filters.to) query = query.where((sale) => sale.createdAt.lte(filters.to!));
  const allSales = await query.all();
  const sales = allSales.filter((sale) =>
    sale.status === "COMPLETED" || sale.status === "PARTIALLY_REFUNDED",
  );

  const saleIds = sales.map((sale) => sale.id);
  const lines = saleIds.length
    ? await db.orm.public.SaleLine.where({ tenantId })
      .where((line) => line.saleId.in(saleIds)).all()
    : [];

  const paymentMethods = new Map<string, { count: number; total: number }>();
  const daily = new Map<string, { count: number; total: number; tax: number }>();
  for (const sale of sales) {
    const method = paymentMethods.get(sale.paymentMethod) ?? { count: 0, total: 0 };
    method.count++;
    method.total += sale.total;
    paymentMethods.set(sale.paymentMethod, method);

    const date = sale.createdAt.toISOString().slice(0, 10);
    const day = daily.get(date) ?? { count: 0, total: 0, tax: 0 };
    day.count++;
    day.total += sale.total;
    day.tax += sale.taxTotal;
    daily.set(date, day);
  }

  const products = new Map<string, {
    productId: string;
    name: string;
    sku: string;
    quantityMilli: bigint;
    amount: number;
    tax: number;
  }>();
  for (const line of lines) {
    const product = products.get(line.productId) ?? {
      productId: line.productId,
      name: line.productName,
      sku: line.sku,
      quantityMilli: 0n,
      amount: 0,
      tax: 0,
    };
    product.quantityMilli += toMilli(line.quantity);
    product.amount += line.lineTotal;
    product.tax += line.taxAmount;
    products.set(line.productId, product);
  }

  return {
    filters,
    summary: {
      transactionCount: sales.length,
      grossSales: sales.reduce((sum, sale) => sum + sale.total, 0),
      taxableSales: sales.reduce((sum, sale) => sum + sale.total - sale.taxTotal, 0),
      discounts: sales.reduce((sum, sale) => sum + sale.discount, 0),
      taxCollected: sales.reduce((sum, sale) => sum + sale.taxTotal, 0),
      amountPaid: sales.reduce((sum, sale) => sum + sale.amountPaid, 0),
      outstanding: sales.reduce((sum, sale) => sum + sale.total - sale.amountPaid, 0),
    },
    paymentMethods: [...paymentMethods].map(([method, values]) => ({ method, ...values })),
    daily: [...daily].sort(([a], [b]) => a.localeCompare(b)).map(([date, values]) => ({ date, ...values })),
    topProducts: [...products.values()]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 20)
      .map(({ quantityMilli, ...product }) => ({
        ...product,
        quantity: fromMilli(quantityMilli),
      })),
  };
};
