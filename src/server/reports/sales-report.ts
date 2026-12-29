import "server-only";

import { db } from "../prisma/db";
import type { ReportFilters } from "./report-utils";
import { reportDateInTimeZone, validateReportFilters } from "./report-utils";
import { fromMilli, toMilli } from "../utils/decimal";
import { getSaleReturnLineTotals } from "./sale-return-totals";
import AppError from "../utils/error";

export const getSalesReport = async (
  tenantId: string,
  filters: ReportFilters = {},
) => {
  await validateReportFilters(tenantId, filters);
  if (!filters.from || !filters.to) throw new AppError("Sales reports require both a start and end date", 400);

  let query = db.orm.public.Sale.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
  });
  query = query.where((sale) => sale.createdAt.gte(filters.from!));
  query = query.where((sale) => sale.createdAt.lte(filters.to!));
  query = query.where((sale) => sale.status.in(["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED"]));
  const sqlTotals = await query.aggregate((aggregate) => ({
    total: aggregate.sum("total"),
    taxTotal: aggregate.sum("taxTotal"),
    saleCount: aggregate.count(),
  }));
  const allSales = await query.all();
  const sales = allSales;

  const saleIds = sales.map((sale) => sale.id);
  const lines = saleIds.length
    ? await db.orm.public.SaleLine.where({ tenantId })
      .where((line) => line.saleId.in(saleIds)).all()
    : [];
  const returnTotals = await getSaleReturnLineTotals(tenantId, saleIds, lines, filters.storeId);
  const returnsBySale = new Map<string, { amount: number; taxAmount: number; cashRefundAmount: number }>();
  for (const line of lines) {
    const returned = returnTotals.get(line.id);
    if (!returned) continue;
    const sale = sales.find((item) => item.id === line.saleId);
    if (!sale) continue;
    const aggregate = returnsBySale.get(sale.id) ?? { amount: 0, taxAmount: 0, cashRefundAmount: 0 };
    aggregate.amount += returned.amount;
    aggregate.taxAmount += returned.taxAmount;
    returnsBySale.set(sale.id, aggregate);
  }
  const cashRefundRows = saleIds.length
    ? await db.orm.public.SaleReturn.where({ tenantId })
      .where((item) => item.saleId.in(saleIds)).all()
    : [];
  const cashRefundBySale = new Map<string, number>();
  for (const item of cashRefundRows) {
    cashRefundBySale.set(item.saleId, (cashRefundBySale.get(item.saleId) ?? 0) + item.cashRefundAmount);
  }
  const legacyReturns = saleIds.length
    ? await db.orm.public.AuditLog.where({ tenantId, action: "sale.return", entityType: "SaleReturn" })
      .where((row) => row.entityId.in(saleIds)).all()
    : [];
  const persistedReturnClients = new Set(cashRefundRows.map((item) => item.clientId));
  for (const row of legacyReturns) {
    if (!row.entityId) continue;
    const metadata = row.metadata as { clientId?: string; cashRefundAmount?: number } | null;
    if (metadata?.clientId && persistedReturnClients.has(metadata.clientId)) continue;
    if (metadata?.cashRefundAmount) {
      cashRefundBySale.set(row.entityId, (cashRefundBySale.get(row.entityId) ?? 0) + metadata.cashRefundAmount);
      const aggregate = returnsBySale.get(row.entityId);
      if (aggregate) aggregate.cashRefundAmount += metadata.cashRefundAmount;
    }
  }

  const paymentMethods = new Map<string, { count: number; total: number }>();
  const daily = new Map<string, { count: number; total: number; tax: number }>();
  const stores = await db.orm.public.Store.where({ tenantId }).all();
  const timeZoneByStore = new Map(stores.map((store) => [store.id, store.timezone]));
  for (const sale of sales) {
    const method = paymentMethods.get(sale.paymentMethod) ?? { count: 0, total: 0 };
    method.count++;
    method.total += sale.total - (returnsBySale.get(sale.id)?.amount ?? 0);
    paymentMethods.set(sale.paymentMethod, method);

    const date = reportDateInTimeZone(sale.createdAt, timeZoneByStore.get(sale.storeId) ?? "Asia/Kolkata");
    const day = daily.get(date) ?? { count: 0, total: 0, tax: 0 };
    day.count++;
    day.total += sale.total - (returnsBySale.get(sale.id)?.amount ?? 0);
    day.tax += sale.taxTotal - (returnsBySale.get(sale.id)?.taxAmount ?? 0);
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
    const returned = returnTotals.get(line.id);
    product.quantityMilli += toMilli(line.quantity) - (returned?.quantityMilli ?? 0n);
    product.amount += line.lineTotal - (returned?.amount ?? 0);
    product.tax += line.taxAmount - (returned?.taxAmount ?? 0);
    products.set(line.productId, product);
  }

  return {
    filters,
    summary: {
      transactionCount: sqlTotals.saleCount ?? 0,
      grossSales: sqlTotals.total ?? 0,
      refunds: [...returnsBySale.values()].reduce((sum, returned) => sum + returned.amount, 0),
      netSales: sales.reduce((sum, sale) => sum + sale.total - (returnsBySale.get(sale.id)?.amount ?? 0), 0),
      taxableSales: sales.reduce((sum, sale) => sum + sale.total - sale.taxTotal - (returnsBySale.get(sale.id)?.amount ?? 0) + (returnsBySale.get(sale.id)?.taxAmount ?? 0), 0),
      discounts: sales.reduce((sum, sale) => sum + sale.discount, 0),
      taxCollected: (sqlTotals.taxTotal ?? 0) - [...returnsBySale.values()].reduce((sum, returned) => sum + returned.taxAmount, 0),
      amountPaid: sales.reduce((sum, sale) => sum + sale.amountPaid, 0),
      outstanding: sales.reduce((sum, sale) => sum + Math.max(
        0,
        sale.total - sale.amountPaid - (returnsBySale.get(sale.id)?.amount ?? 0) + (cashRefundBySale.get(sale.id) ?? 0),
      ), 0),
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
