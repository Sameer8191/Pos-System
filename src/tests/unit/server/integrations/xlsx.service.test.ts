import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { createGstWorkbook } from "../../../../server/integrations/reports/xlsx.service";
import type { getGstReport } from "../../../../server/reports/gst-report";

describe("GST XLSX export", () => {
  it("writes the summary, rate, purchase, and input tax credit sheets", async () => {
    const report = {
      filters: { storeId: "aaaaaaaaaaaaaaaaaaaaaaaa", from: new Date("2026-04-01"), to: new Date("2026-04-30") },
      filingReady: false,
      filingNotice: "Test report only.",
      summary: { taxableSales: 10000, outputTax: 1800, taxablePurchases: 4000, inputTax: 720, netTax: 1080 },
      byRate: [{ rateBps: 1800, salesTaxable: 10000, outputTax: 1800, purchaseTaxable: 4000, inputTax: 720 }],
      salesByHsn: [{ rateBps: 1800, hsnCode: "1234", taxableAmount: 10000, taxAmount: 1800, cgstAmount: 900, sgstAmount: 900, igstAmount: 0 }],
      creditNotes: [],
      creditNotesByHsn: [],
      purchasesByHsn: [{ rateBps: 1800, hsnCode: "1234", taxableAmount: 4000, taxAmount: 720, cgstAmount: 360, sgstAmount: 360, igstAmount: 0 }],
      inputTaxBasis: "Goods receipt date; supplier returns are deducted by return issue date.",
      hsnCodeBasis: "Sale-time HSN snapshot.",
      interstateSplitAvailable: true,
    } as Awaited<ReturnType<typeof getGstReport>>;
    const buffer = await createGstWorkbook(report, { fromDate: "2026-04-01", toDate: "2026-04-30" });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);

    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "GST Summary", "Sales by Tax Rate", "Credit Notes", "Sales by HSN", "Purchase Tax Summary", "Input Tax Credit",
    ]);
    expect(workbook.getWorksheet("GST Summary")?.getCell("B5").value).toBe(10000);
    expect(workbook.getWorksheet("Input Tax Credit")?.getCell("D2").value).toBe(720);
  });
});
