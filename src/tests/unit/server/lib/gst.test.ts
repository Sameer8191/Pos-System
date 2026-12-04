import { describe, expect, it } from "vitest";
import {
  addGst,
  calculateGst,
  calculateIgst,
  removeGst,
  splitGst,
} from "../../../../server/lib/gst";

describe("GST utilities", () => {
  it("calculates and adds GST to a taxable amount", () => {
    expect(calculateGst(1000, 18)).toBe(180);
    expect(addGst(1000, 18)).toBe(1180);
  });

  it("recovers the taxable amount from a GST-inclusive amount", () => {
    expect(removeGst(1180, 18)).toBeCloseTo(1000);
  });

  it("splits GST evenly between CGST and SGST and calculates IGST", () => {
    expect(splitGst(1000, 18)).toEqual({ cgst: 90, sgst: 90 });
    expect(calculateIgst(1000, 18)).toBe(180);
  });

  it("keeps the rounded GST split equal to the total tax", () => {
    const split = splitGst(0.03, 18);
    expect(split.cgst + split.sgst).toBe(calculateGst(0.03, 18));
  });
});
