import { describe, expect, it } from "vitest";
import { createSaleSchema } from "../../../../server/validators/sale.schema";

describe("sale schema", () => {
  const validSale = {
    items: [{ productId: "product-1", quantity: 2 }],
    paymentMethod: "UPI",
    amountPaid: 25,
  };

  it("accepts a sale and defaults the discount to zero", () => {
    expect(createSaleSchema.parse(validSale)).toMatchObject({ discount: 0 });
  });

  it("requires line items with positive integer quantities", () => {
    expect(
      createSaleSchema.safeParse({ ...validSale, items: [] }).success,
    ).toBe(false);
    expect(
      createSaleSchema.safeParse({
        ...validSale,
        items: [{ productId: "product-1", quantity: 1.5 }],
      }).success,
    ).toBe(false);
  });

  it("rejects unsupported payment methods and negative payments", () => {
    expect(
      createSaleSchema.safeParse({ ...validSale, paymentMethod: "CHEQUE" })
        .success,
    ).toBe(false);
    expect(
      createSaleSchema.safeParse({ ...validSale, amountPaid: -1 }).success,
    ).toBe(false);
  });

  it("accepts every payment method defined by the database contract", () => {
    for (const paymentMethod of ["CASH", "CARD", "UPI", "CREDIT", "WALLET", "OTHER"]) {
      expect(
        createSaleSchema.safeParse({ ...validSale, paymentMethod }).success,
      ).toBe(true);
    }
  });
});
