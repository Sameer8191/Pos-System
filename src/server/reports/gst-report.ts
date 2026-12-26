import "server-only";

import { db } from "../prisma/db";
import type { ReportFilters } from "./report-utils";
import { validateReportFilters } from "./report-utils";
import { getSaleReturnLineTotals } from "./sale-return-totals";

type TaxRow = {
  rateBps: number;
  hsnCode: string | null;
  taxableAmount: number;
  taxAmount: number;
};

export const getGstReport = async (
  tenantId: string,
  filters: ReportFilters = {},
) => {
  await validateReportFilters(tenantId, filters);

  let saleQuery = db.orm.public.Sale.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
  });
  let purchaseQuery = db.orm.public.Purchase.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
  });
  if (filters.from) {
    saleQuery = saleQuery.where((sale) => sale.createdAt.gte(filters.from!));
    purchaseQuery = purchaseQuery.where((purchase) => purchase.createdAt.gte(filters.from!));
  }
  if (filters.to) {
    saleQuery = saleQuery.where((sale) => sale.createdAt.lte(filters.to!));
    purchaseQuery = purchaseQuery.where((purchase) => purchase.createdAt.lte(filters.to!));
  }

  const [allSales, allPurchases] = await Promise.all([saleQuery.all(), purchaseQuery.all()]);
  const sales = allSales.filter((sale) =>
    ["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED"].includes(String(sale.status)),
  );
  const purchases = allPurchases.filter((purchase) => ["RECEIVED", "PARTIALLY_RECEIVED"].includes(String(purchase.status)));
  const [saleLines, purchaseLines] = await Promise.all([
    sales.length
      ? db.orm.public.SaleLine.where({ tenantId })
        .where((line) => line.saleId.in(sales.map((sale) => sale.id))).all()
      : Promise.resolve([]),
    purchases.length
      ? db.orm.public.PurchaseLine.where({ tenantId })
        .where((line) => line.purchaseId.in(purchases.map((purchase) => purchase.id))).all()
      : Promise.resolve([]),
  ]);
  const returnTotals = await getSaleReturnLineTotals(
    tenantId,
    sales.map((sale) => sale.id),
    saleLines,
    filters.storeId,
  );

  const productIds = [...new Set([
    ...saleLines.map((line) => line.productId),
    ...purchaseLines.map((line) => line.productId),
  ])];
  const products = productIds.length
    ? await db.orm.public.Product.where({ tenantId })
      .where((product) => product.id.in(productIds)).all()
    : [];
  const hsnByProductId = new Map(products.map((product) => [product.id, product.hsnCode]));

  const outputTax = new Map<string, TaxRow>();
  for (const line of saleLines) {
    const returned = returnTotals.get(line.id);
    const returnedAmount = returned?.amount ?? 0;
    const returnedTax = returned?.taxAmount ?? 0;
    const hsnCode = hsnByProductId.get(line.productId) ?? null;
    const key = `${line.taxRateBps}:${hsnCode ?? ""}`;
    const row = outputTax.get(key) ?? {
      rateBps: line.taxRateBps,
      hsnCode,
      taxableAmount: 0,
      taxAmount: 0,
    };
    row.taxableAmount += line.lineTotal - returnedAmount - line.taxAmount + returnedTax;
    row.taxAmount += line.taxAmount - returnedTax;
    outputTax.set(key, row);
  }

  const inputTax = new Map<string, TaxRow>();
  for (const line of purchaseLines) {
    const hsnCode = hsnByProductId.get(line.productId) ?? null;
    const key = `${line.taxRateBps}:${hsnCode ?? ""}`;
    const row = inputTax.get(key) ?? {
      rateBps: line.taxRateBps,
      hsnCode,
      taxableAmount: 0,
      taxAmount: 0,
    };
    row.taxableAmount += line.lineTotal - line.taxAmount;
    row.taxAmount += line.taxAmount;
    inputTax.set(key, row);
  }

  const rates = [...new Set([
    ...[...outputTax.values()].map((row) => row.rateBps),
    ...[...inputTax.values()].map((row) => row.rateBps),
  ])].sort((a, b) => a - b);
  const outputTaxTotal = [...outputTax.values()].reduce((sum, row) => sum + row.taxAmount, 0);
  const inputTaxTotal = [...inputTax.values()].reduce((sum, row) => sum + row.taxAmount, 0);

  return {
    filters,
    summary: {
      taxableSales: [...outputTax.values()].reduce((sum, row) => sum + row.taxableAmount, 0),
      outputTax: outputTaxTotal,
      taxablePurchases: [...inputTax.values()].reduce((sum, row) => sum + row.taxableAmount, 0),
      inputTax: inputTaxTotal,
      netTax: outputTaxTotal - inputTaxTotal,
    },
    byRate: rates.map((rateBps) => {
      const sales = [...outputTax.values()].filter((row) => row.rateBps === rateBps);
      const purchases = [...inputTax.values()].filter((row) => row.rateBps === rateBps);
      return {
        rateBps,
        salesTaxable: sales.reduce((sum, row) => sum + row.taxableAmount, 0),
        outputTax: sales.reduce((sum, row) => sum + row.taxAmount, 0),
        purchaseTaxable: purchases.reduce((sum, row) => sum + row.taxableAmount, 0),
        inputTax: purchases.reduce((sum, row) => sum + row.taxAmount, 0),
      };
    }),
    salesByHsn: [...outputTax.values()].sort((a, b) =>
      a.rateBps - b.rateBps || (a.hsnCode ?? "").localeCompare(b.hsnCode ?? ""),
    ),
    purchasesByHsn: [...inputTax.values()].sort((a, b) =>
      a.rateBps - b.rateBps || (a.hsnCode ?? "").localeCompare(b.hsnCode ?? ""),
    ),
    hsnCodeBasis: "Current product catalog; historical sale lines do not store an HSN snapshot.",
    interstateSplitAvailable: false,
  };
};
