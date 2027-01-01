import "server-only";

import { db } from "../prisma/db";
import type { ReportFilters } from "./report-utils";
import { validateReportFilters } from "./report-utils";
import { toMilli } from "../utils/decimal";
import AppError from "../utils/error";

type TaxRow = {
  rateBps: number;
  hsnCode: string | null;
  taxableAmount: number;
  taxAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
};

const rowFor = (map: Map<string, TaxRow>, rateBps: number, hsnCode: string | null) => {
  const key = `${rateBps}:${hsnCode ?? ""}`;
  let row = map.get(key);
  if (!row) {
    row = { rateBps, hsnCode, taxableAmount: 0, taxAmount: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0 };
    map.set(key, row);
  }
  return row;
};

export const getGstReport = async (tenantId: string, filters: ReportFilters = {}) => {
  await validateReportFilters(tenantId, filters);
  if (!filters.from || !filters.to) throw new AppError("GST reports require both a start and end date", 400);

  let saleQuery = db.orm.public.Sale.where({ tenantId, ...(filters.storeId && { storeId: filters.storeId }) })
    .where((sale) => sale.status.in(["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED"]));
  saleQuery = saleQuery.where((sale) => sale.createdAt.gte(filters.from!));
  saleQuery = saleQuery.where((sale) => sale.createdAt.lte(filters.to!));
  const sales = await saleQuery.all();
  const saleIds = sales.map((sale) => sale.id);
  const saleLines = saleIds.length
    ? await db.orm.public.SaleLine.where({ tenantId }).where((line) => line.saleId.in(saleIds)).all()
    : [];

  // Credit notes belong to the issue date, not the original invoice month.
  const returnQuery = db.orm.public.SaleReturn.where({ tenantId, ...(filters.storeId && { storeId: filters.storeId }) })
    .where((row) => row.createdAt.gte(filters.from!))
    .where((row) => row.createdAt.lte(filters.to!));
  const returns = await returnQuery.all();
  const returnLines = returns.length
    ? await db.orm.public.SaleReturnLine.where({ tenantId })
      .where((line) => line.saleReturnId.in(returns.map((item) => item.id))).all()
    : [];
  const returnLineIds = [...new Set(returnLines.map((line) => line.saleLineId))];
  const returnSaleLines = returnLineIds.length
    ? await db.orm.public.SaleLine.where({ tenantId }).where((line) => line.id.in(returnLineIds)).all()
    : [];
  const saleLineById = new Map([...saleLines, ...returnSaleLines].map((line) => [line.id, line]));
  const outputTax = new Map<string, TaxRow>();
  for (const line of saleLines) {
    const row = rowFor(outputTax, line.taxRateBps, line.hsnCode);
    row.taxableAmount += line.lineTotal - line.taxAmount;
    row.taxAmount += line.taxAmount;
    row.cgstAmount += line.cgstAmount;
    row.sgstAmount += line.sgstAmount;
    row.igstAmount += line.igstAmount;
  }
  const creditTax = new Map<string, TaxRow>();
  const creditNotes = returns.map((creditNote) => {
    let taxableAmount = 0;
    let taxAmount = 0;
    for (const returned of returnLines.filter((line) => line.saleReturnId === creditNote.id)) {
      const line = saleLineById.get(returned.saleLineId);
      if (!line) continue;
      const row = rowFor(creditTax, line.taxRateBps, line.hsnCode);
      const base = returned.amount - returned.taxAmount;
      const hasSplit = line.cgstAmount + line.sgstAmount + line.igstAmount === line.taxAmount;
      const cgst = hasSplit && line.taxAmount > 0 ? Math.round(returned.taxAmount * line.cgstAmount / line.taxAmount) : 0;
      const sgst = hasSplit && line.taxAmount > 0 ? Math.round(returned.taxAmount * line.sgstAmount / line.taxAmount) : 0;
      const igst = hasSplit ? returned.taxAmount - cgst - sgst : 0;
      row.taxableAmount += base;
      row.taxAmount += returned.taxAmount;
      row.cgstAmount += cgst;
      row.sgstAmount += sgst;
      row.igstAmount += igst;
      taxableAmount += base;
      taxAmount += returned.taxAmount;
    }
    return { id: creditNote.id, creditNoteNumber: creditNote.creditNoteNumber, issuedAt: creditNote.createdAt, refundAmount: creditNote.refundAmount, taxableAmount, taxAmount };
  });

  // Input tax follows the goods receipt date. Returns are deducted by their own
  // issue date, so a later return does not rewrite the earlier receipt period.
  const scopedPurchases = db.orm.public.Purchase.where({ tenantId, ...(filters.storeId && { storeId: filters.storeId }) });
  const storePurchaseIds = (await scopedPurchases.all()).map((purchase) => purchase.id);
  const receiptQuery = db.orm.public.GoodsReceipt.where({ tenantId })
    .where((receipt) => receipt.purchaseId.in(storePurchaseIds))
    .where((receipt) => receipt.receivedAt.gte(filters.from!))
    .where((receipt) => receipt.receivedAt.lte(filters.to!));
  const receipts = await receiptQuery.all();
  const receiptLines = receipts.length
    ? await db.orm.public.GoodsReceiptLine.where({ tenantId })
      .where((line) => line.goodsReceiptId.in(receipts.map((receipt) => receipt.id))).all()
    : [];
  const receiptsByPurchaseLine = new Map<string, bigint>();
  for (const receiptLine of receiptLines) {
    const quantity = toMilli(String(receiptLine.acceptedQuantity));
    receiptsByPurchaseLine.set(receiptLine.purchaseLineId, (receiptsByPurchaseLine.get(receiptLine.purchaseLineId) ?? 0n) + quantity);
  }
  const purchaseReturns = storePurchaseIds.length
    ? await db.orm.public.PurchaseReturn.where({ tenantId })
      .where((row) => row.purchaseId.in(storePurchaseIds))
      .where((row) => row.createdAt.gte(filters.from!))
      .where((row) => row.createdAt.lte(filters.to!)).all()
    : [];
  const purchaseReturnLines = purchaseReturns.length
    ? await db.orm.public.PurchaseReturnLine.where({ tenantId })
      .where((line) => line.purchaseReturnId.in(purchaseReturns.map((row) => row.id))).all()
    : [];
  const purchaseLineIds = [...new Set([
    ...receiptLines.map((line) => line.purchaseLineId),
    ...purchaseReturnLines.map((line) => line.purchaseLineId),
  ])];
  const purchaseLines = purchaseLineIds.length
    ? await db.orm.public.PurchaseLine.where({ tenantId }).where((line) => line.id.in(purchaseLineIds)).all()
    : [];
  const purchaseLineById = new Map(purchaseLines.map((line) => [line.id, line]));
  const returnedByPurchaseLine = new Map<string, { taxable: number; tax: number }>();
  for (const returned of purchaseReturnLines) {
    const total = returnedByPurchaseLine.get(returned.purchaseLineId) ?? { taxable: 0, tax: 0 };
    total.taxable += returned.lineTotal - returned.taxAmount;
    total.tax += returned.taxAmount;
    returnedByPurchaseLine.set(returned.purchaseLineId, total);
  }
  const inputTax = new Map<string, TaxRow>();
  for (const [purchaseLineId, receivedMilli] of receiptsByPurchaseLine) {
    const line = purchaseLineById.get(purchaseLineId);
    if (!line) continue;
    const orderedMilli = toMilli(String(line.quantity));
    if (orderedMilli <= 0n) continue;
    const received = receivedMilli > orderedMilli ? orderedMilli : receivedMilli;
    const receivedTax = Number(BigInt(line.taxAmount) * received / orderedMilli);
    const receivedBase = Number(BigInt(line.lineTotal - line.taxAmount) * received / orderedMilli);
    const returned = returnedByPurchaseLine.get(purchaseLineId) ?? { taxable: 0, tax: 0 };
    const row = rowFor(inputTax, line.taxRateBps, null);
    row.taxableAmount += receivedBase - returned.taxable;
    row.taxAmount += receivedTax - returned.tax;
  }
  for (const [purchaseLineId, returned] of returnedByPurchaseLine) {
    if (receiptsByPurchaseLine.has(purchaseLineId)) continue;
    const line = purchaseLineById.get(purchaseLineId);
    if (!line) continue;
    const row = rowFor(inputTax, line.taxRateBps, null);
    row.taxableAmount -= returned.taxable;
    row.taxAmount -= returned.tax;
  }

  const rates = [...new Set([
    ...[...outputTax.values()].map((row) => row.rateBps),
    ...[...creditTax.values()].map((row) => row.rateBps),
    ...[...inputTax.values()].map((row) => row.rateBps),
  ])].sort((a, b) => a - b);
  const outputTaxTotal = [...outputTax.values()].reduce((sum, row) => sum + row.taxAmount, 0) - [...creditTax.values()].reduce((sum, row) => sum + row.taxAmount, 0);
  const inputTaxTotal = [...inputTax.values()].reduce((sum, row) => sum + row.taxAmount, 0);
  const purchaseTaxable = [...inputTax.values()].reduce((sum, row) => sum + row.taxableAmount, 0);

  return {
    filters,
    filingReady: false,
    filingNotice: "Do not use for filing until an accountant validates the store's GST treatment and source documents.",
    inputTaxBasis: "Goods receipt date; supplier returns are deducted by return issue date.",
    summary: {
      taxableSales: [...outputTax.values()].reduce((sum, row) => sum + row.taxableAmount, 0) - [...creditTax.values()].reduce((sum, row) => sum + row.taxableAmount, 0),
      outputTax: outputTaxTotal,
      taxablePurchases: purchaseTaxable,
      inputTax: inputTaxTotal,
      netTax: outputTaxTotal - inputTaxTotal,
    },
    byRate: rates.map((rateBps) => {
      const sales = [...outputTax.values()].filter((row) => row.rateBps === rateBps);
      const credits = [...creditTax.values()].filter((row) => row.rateBps === rateBps);
      const purchases = [...inputTax.values()].filter((row) => row.rateBps === rateBps);
      return {
        rateBps,
        salesTaxable: sales.reduce((sum, row) => sum + row.taxableAmount, 0) - credits.reduce((sum, row) => sum + row.taxableAmount, 0),
        outputTax: sales.reduce((sum, row) => sum + row.taxAmount, 0) - credits.reduce((sum, row) => sum + row.taxAmount, 0),
        purchaseTaxable: purchases.reduce((sum, row) => sum + row.taxableAmount, 0),
        inputTax: purchases.reduce((sum, row) => sum + row.taxAmount, 0),
      };
    }),
    salesByHsn: [...outputTax.values()].sort((a, b) => a.rateBps - b.rateBps || (a.hsnCode ?? "").localeCompare(b.hsnCode ?? "")),
    creditNotes,
    creditNotesByHsn: [...creditTax.values()].sort((a, b) => a.rateBps - b.rateBps || (a.hsnCode ?? "").localeCompare(b.hsnCode ?? "")),
    purchasesByHsn: [...inputTax.values()].sort((a, b) => a.rateBps - b.rateBps || (a.hsnCode ?? "").localeCompare(b.hsnCode ?? "")),
    hsnCodeBasis: "Sale-time HSN snapshot; legacy sale lines without a snapshot are reported under an empty HSN code.",
    interstateSplitAvailable: saleLines.every((line) => line.cgstAmount + line.sgstAmount + line.igstAmount === line.taxAmount),
  };
};
