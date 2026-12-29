import "server-only";
import ExcelJS from "exceljs";
import type { getGstReport } from "@/src/server/reports/gst-report";

type GstReport = Awaited<ReturnType<typeof getGstReport>>;

const styleHeader = (sheet: ExcelJS.Worksheet) => {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E78" } };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.columns.forEach((column) => { column.width = Math.min(32, Math.max(14, column.width ?? 14)); });
};

export const createGstWorkbook = async (
  report: GstReport,
  period: { fromDate: string; toDate: string },
): Promise<Buffer> => {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "POS System";
  workbook.created = new Date();
  workbook.subject = `GST export ${period.fromDate} to ${period.toDate}`;

  const summary = workbook.addWorksheet("GST Summary");
  summary.addRow(["GST Summary", ""]);
  summary.addRow(["From date", period.fromDate]);
  summary.addRow(["To date", period.toDate]);
  summary.addRow(["Metric", "Amount (paise)"]);
  summary.addRow(["Taxable sales", report.summary.taxableSales]);
  summary.addRow(["Output tax", report.summary.outputTax]);
  summary.addRow(["Taxable purchases", report.summary.taxablePurchases]);
  summary.addRow(["Input tax / ITC", report.summary.inputTax]);
  summary.addRow(["Net tax", report.summary.netTax]);
  summary.addRow(["Filing status", "Not filing ready; accountant review required"]);
  summary.addRow(["Input tax date basis", report.inputTaxBasis]);
  summary.getRow(4).font = { bold: true };
  summary.columns = [{ width: 28 }, { width: 22 }];

  const byRate = workbook.addWorksheet("Sales by Tax Rate");
  byRate.addRow(["Tax rate (basis points)", "Taxable sales (paise)", "Output tax (paise)"]);
  report.byRate.forEach((row) => byRate.addRow([row.rateBps, row.salesTaxable, row.outputTax]));
  styleHeader(byRate);

  const creditNotes = workbook.addWorksheet("Credit Notes");
  creditNotes.addRow(["Credit note number", "Issued at", "Refund (paise)", "Taxable amount (paise)", "Tax amount (paise)"]);
  report.creditNotes.forEach((row) => creditNotes.addRow([
    row.creditNoteNumber ?? "",
    row.issuedAt.toISOString(),
    row.refundAmount,
    row.taxableAmount,
    row.taxAmount,
  ]));
  styleHeader(creditNotes);

  const salesByHsn = workbook.addWorksheet("Sales by HSN");
  salesByHsn.addRow(["HSN code", "Tax rate (basis points)", "Taxable amount (paise)", "CGST (paise)", "SGST (paise)", "IGST (paise)"]);
  report.salesByHsn.forEach((row) => salesByHsn.addRow([
    row.hsnCode ?? "", row.rateBps, row.taxableAmount, row.cgstAmount, row.sgstAmount, row.igstAmount,
  ]));
  styleHeader(salesByHsn);

  const purchases = workbook.addWorksheet("Purchase Tax Summary");
  purchases.addRow(["Tax rate (basis points)", "Taxable purchases (paise)", "Input tax (paise)"]);
  report.byRate.forEach((row) => purchases.addRow([row.rateBps, row.purchaseTaxable, row.inputTax]));
  styleHeader(purchases);

  const itc = workbook.addWorksheet("Input Tax Credit");
  itc.addRow(["Tax rate (basis points)", "HSN code", "Taxable purchases (paise)", "Input tax credit (paise)"]);
  report.purchasesByHsn.forEach((row) => itc.addRow([row.rateBps, row.hsnCode ?? "", row.taxableAmount, row.taxAmount]));
  styleHeader(itc);

  return Buffer.from(await workbook.xlsx.writeBuffer());
};
