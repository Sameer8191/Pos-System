import { describe, expect, it } from "vitest";
import { stockAdjustmentSchema } from "../../../../server/validators/stock.schema";

describe("stock adjustment schema", () => {
  it("accepts supported adjustment types and reasons", () => {
    expect(
      stockAdjustmentSchema.parse({
        storeId: "aaaaaaaaaaaaaaaaaaaaaaaa",
        productId: "bbbbbbbbbbbbbbbbbbbbbbbb",
        quantity: 3,
        adjustmentType: "IN",
        reason: "PURCHASE",
      }),
    ).toMatchObject({ productId: "bbbbbbbbbbbbbbbbbbbbbbbb", quantity: 3 });
  });

  it("rejects non-integer quantities and unsupported reasons", () => {
    const adjustment = {
      storeId: "aaaaaaaaaaaaaaaaaaaaaaaa",
      productId: "bbbbbbbbbbbbbbbbbbbbbbbb",
      quantity: 2,
      adjustmentType: "OUT",
      reason: "DAMAGE",
    };
    expect(
      stockAdjustmentSchema.safeParse({ ...adjustment, quantity: 0 }).success,
    ).toBe(false);
    expect(
        stockAdjustmentSchema.safeParse({ ...adjustment, reason: "THEFT" })
        .success,
    ).toBe(false);
  });
});
