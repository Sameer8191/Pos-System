import { describe, expect, it } from "vitest";
import { paiseSchema, positivePaiseSchema } from "../../../../server/validators/common/money.schema";

describe("paise schemas", () => {
  it("accepts values representable by Prisma Int", () => {
    expect(paiseSchema.safeParse(0).success).toBe(true);
    expect(paiseSchema.safeParse(2_147_483_647).success).toBe(true);
    expect(positivePaiseSchema.safeParse(1).success).toBe(true);
  });

  it("rejects fractional, negative, and out-of-range values", () => {
    for (const value of [-1, 1.5, 2_147_483_648, Number.MAX_SAFE_INTEGER]) {
      expect(paiseSchema.safeParse(value).success).toBe(false);
    }
    expect(positivePaiseSchema.safeParse(0).success).toBe(false);
  });
});
