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
  const periodReturns = await db.orm.public.SaleReturn.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
  }).where((row) => row.createdAt.gte(filters.from!))
    .where((row) => row.createdAt.lte(filters.to!)).all();
  const periodLegacyReturns = await db.orm.public.AuditLog.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
    action: "sale.return",
    entityType: "SaleReturn",
  }).where((row) => row.createdAt.gte(filters.from!))
    .where((row) => row.createdAt.lte(filters.to!)).all();
  const returnSaleIds = [
    ...periodReturns.map((item) => item.saleId),
    ...periodLegacyReturns.flatMap((row) => row.entityId ? [row.entityId] : []),
  ];
  const allSaleIds = [...new Set([...saleIds, ...returnSaleIds])];
  const returnedSales = returnSaleIds.length
    ? await db.orm.public.Sale.where({ tenantId }).where((sale) => sale.id.in(returnSaleIds)).all()
    : [];
  const lines = allSaleIds.length
    ? await db.orm.public.SaleLine.where({ tenantId })
      .where((line) => line.saleId.in(allSaleIds)).all()
    : [];
  const returnTotals = await getSaleReturnLineTotals(tenantId, allSaleIds, lines, filters.storeId, filters);
  const returnsBySale = new Map<string, { amount: number; taxAmount: number; cashRefundAmount: number }>();
  const allSaleById = new Map([...sales, ...returnedSales].map((sale) => [sale.id, sale]));
  for (const line of lines) {
    const returned = returnTotals.get(line.id);
    if (!returned) continue;
    const sale = allSaleById.get(line.saleId);
    if (!sale) continue;
    const aggregate = returnsBySale.get(sale.id) ?? { amount: 0, taxAmount: 0, cashRefundAmount: 0 };
    aggregate.amount += returned.amount;
    aggregate.taxAmount += returned.taxAmount;
    returnsBySale.set(sale.id, aggregate);
  }
  const cashRefundRows = periodReturns;
  const cashRefundBySale = new Map<string, number>();
  for (const item of cashRefundRows) {
    cashRefundBySale.set(item.saleId, (cashRefundBySale.get(item.saleId) ?? 0) + item.cashRefundAmount);
  }
  const legacyReturns = periodLegacyReturns;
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
    day.total += sale.total;
    day.tax += sale.taxTotal;
    daily.set(date, day);
  }

  for (const returned of periodReturns) {
    const date = reportDateInTimeZone(returned.createdAt, timeZoneByStore.get(returned.storeId) ?? "Asia/Kolkata");
    const day = daily.get(date) ?? { count: 0, total: 0, tax: 0 };
    const returnedLines = await db.orm.public.SaleReturnLine.where({ tenantId, saleReturnId: returned.id }).all();
    day.total -= returnedLines.reduce((sum, line) => sum + line.amount, 0);
    day.tax -= returnedLines.reduce((sum, line) => sum + line.taxAmount, 0);
    daily.set(date, day);
  }
  for (const row of periodLegacyReturns) {
    const metadata = row.metadata as { clientId?: string; items?: { amount?: number; taxAmount?: number }[] } | null;
    if (metadata?.clientId && persistedReturnClients.has(metadata.clientId)) continue;
    if (!metadata?.items) continue;
    const date = reportDateInTimeZone(row.createdAt, timeZoneByStore.get(row.storeId ?? "") ?? "Asia/Kolkata");
    const day = daily.get(date) ?? { count: 0, total: 0, tax: 0 };
    day.total -= metadata.items.reduce((sum, item) => sum + (item.amount ?? 0), 0);
    day.tax -= metadata.items.reduce((sum, item) => sum + (item.taxAmount ?? 0), 0);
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
  for (const line of lines.filter((item) => saleIds.includes(item.saleId))) {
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
  for (const line of lines) {
    const returned = returnTotals.get(line.id);
    const product = products.get(line.productId);
    if (!returned || !product || saleIds.includes(line.saleId)) continue;
    product.quantityMilli -= returned.quantityMilli;
    product.amount -= returned.amount;
    product.tax -= returned.taxAmount;
  }

  const returnedAmount = [...returnsBySale.values()].reduce((sum, returned) => sum + returned.amount, 0);
  const returnedTax = [...returnsBySale.values()].reduce((sum, returned) => sum + returned.taxAmount, 0);

  return {
    filters,
    summary: {
      transactionCount: sqlTotals.saleCount ?? 0,
      grossSales: sqlTotals.total ?? 0,
      refunds: returnedAmount,
      netSales: (sqlTotals.total ?? 0) - returnedAmount,
      taxableSales: sales.reduce((sum, sale) => sum + sale.total - sale.taxTotal, 0) - (returnedAmount - returnedTax),
      discounts: sales.reduce((sum, sale) => sum + sale.discount, 0),
      taxCollected: (sqlTotals.taxTotal ?? 0) - returnedTax,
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
