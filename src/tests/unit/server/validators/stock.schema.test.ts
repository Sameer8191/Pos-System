import { describe, expect, it } from "vitest";
import { stockAdjustmentSchema } from "../../../../server/validators/inventory/stock.schema";

describe("stock adjustment schema", () => {
  it("accepts a decimal manual adjustment with an audit note", () => {
    expect(
      stockAdjustmentSchema.parse({
        storeId: "aaaaaaaaaaaaaaaaaaaaaaaa",
        productId: "bbbbbbbbbbbbbbbbbbbbbbbb",
        quantity: 1.25,
        adjustmentType: "IN",
        reason: "MANUAL_ADJUSTMENT",
        note: "Stock count correction",
      }),
    ).toMatchObject({ productId: "bbbbbbbbbbbbbbbbbbbbbbbb", quantity: "1.25" });
  });

  it("rejects contradictory reasons, zero quantities, and automatic ledger reasons", () => {
    const adjustment = {
      storeId: "aaaaaaaaaaaaaaaaaaaaaaaa",
      productId: "bbbbbbbbbbbbbbbbbbbbbbbb",
      quantity: 2,
      adjustmentType: "OUT",
      reason: "DAMAGE",
      note: "Damaged goods",
    };
    expect(
      stockAdjustmentSchema.safeParse({ ...adjustment, quantity: 0 }).success,
    ).toBe(false);
    expect(stockAdjustmentSchema.safeParse({ ...adjustment, adjustmentType: "IN" }).success).toBe(false);
    expect(stockAdjustmentSchema.safeParse({ ...adjustment, reason: "SALE_RETURN" }).success).toBe(false);
  });
});
