import { describe, expect, it } from "vitest";
import {
  nonNegativeQuantitySchema,
  positiveQuantitySchema,
  signedQuantitySchema,
} from "../../../../server/validators/common/quantity.schema";

describe("shared quantity schemas", () => {
  it("accepts decimal quantities and exact zero/nonzero boundaries", () => {
    expect(positiveQuantitySchema.parse(0.001)).toBe("0.001");
    expect(nonNegativeQuantitySchema.parse("0.000")).toBe("0.000");
    expect(signedQuantitySchema.parse(-1.25)).toBe("-1.25");
  });

  it("rejects zero positive/signed values and precision beyond NumericString(14,3)", () => {
    expect(positiveQuantitySchema.safeParse("0.000").success).toBe(false);
    expect(signedQuantitySchema.safeParse("-0.000").success).toBe(false);
    expect(nonNegativeQuantitySchema.safeParse("1.0001").success).toBe(false);
    expect(positiveQuantitySchema.safeParse("100000000000").success).toBe(false);
  });
});
