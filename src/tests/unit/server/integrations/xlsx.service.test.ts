import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { createGstWorkbook } from "../../../../server/integrations/reports/xlsx.service";
import type { getGstReport } from "../../../../server/reports/gst-report";

describe("GST XLSX export", () => {
  it("writes the summary, rate, purchase, and input tax credit sheets", async () => {
    const report = {
      summary: { taxableSales: 10000, outputTax: 1800, taxablePurchases: 4000, inputTax: 720, netTax: 1080 },
      byRate: [{ rateBps: 1800, salesTaxable: 10000, outputTax: 1800, purchaseTaxable: 4000, inputTax: 720 }],
      purchasesByHsn: [{ rateBps: 1800, hsnCode: "1234", taxableAmount: 4000, taxAmount: 720 }],
    } as Awaited<ReturnType<typeof getGstReport>>;
    const buffer = await createGstWorkbook(report, { fromDate: "2026-04-01", toDate: "2026-04-30" });
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);

    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      "GST Summary", "Sales by Tax Rate", "Purchase Tax Summary", "Input Tax Credit",
    ]);
    expect(workbook.getWorksheet("GST Summary")?.getCell("B5").value).toBe(10000);
    expect(workbook.getWorksheet("Input Tax Credit")?.getCell("D2").value).toBe(720);
  });
});
