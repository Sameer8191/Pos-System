
import { describe, it, expect } from "vitest";
import {
  getFinancialYear,
  getFinancialYearEnd,
  getFinancialYearStart,
} from "../../../../server/lib/date";

describe("financial year utilities", () => {
  it("uses April 1 as the financial year boundary", () => {
    expect(getFinancialYear(new Date(2025, 2, 31))).toBe("2024-25");
    expect(getFinancialYear(new Date(2025, 3, 1))).toBe("2025-26");
  });

  it("returns the start of the financial year containing the date", () => {
    const start = getFinancialYearStart(new Date(2025, 1, 15));

    expect(start.toISOString()).toBe("2024-03-31T18:30:00.000Z");
  });

  it("returns the end of the financial year containing the date", () => {
    const end = getFinancialYearEnd(new Date(2024, 3, 1));

    expect(end.toISOString()).toBe("2025-03-31T18:29:59.999Z");
  });

  it("uses the store timezone at the financial-year boundary", () => {
    expect(getFinancialYear(new Date("2025-03-31T20:00:00.000Z"))).toBe(
      "2025-26",
    );
    expect(
      getFinancialYear(new Date("2025-03-31T20:00:00.000Z"), "UTC"),
    ).toBe("2024-25");
  });
});
