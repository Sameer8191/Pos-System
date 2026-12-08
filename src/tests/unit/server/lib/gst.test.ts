import { describe, expect, it } from "vitest";
import {
  addGst,
  calculateGst,
  calculateIgst,
  removeGst,
  splitGst,
} from "../../../../server/lib/gst";

describe("GST utilities", () => {
  it("calculates GST from integer paise and basis-point rates", () => {
    expect(calculateGst(100_000, 1_800)).toBe(18_000);
    expect(addGst(100_000, 1_800)).toBe(118_000);
  });

  it("recovers a taxable amount from a GST-inclusive amount", () => {
    expect(removeGst(118_000, 1_800)).toBe(100_000);
  });

  it("splits GST between CGST and SGST and calculates IGST", () => {
    expect(splitGst(100_000, 1_800)).toEqual({ cgst: 9_000, sgst: 9_000 });
    expect(calculateIgst(100_000, 1_800)).toBe(18_000);
  });

  it("keeps the rounded GST split equal to the total tax", () => {
    const split = splitGst(3, 1_800);
    expect(split.cgst + split.sgst).toBe(calculateGst(3, 1_800));
  });
});
