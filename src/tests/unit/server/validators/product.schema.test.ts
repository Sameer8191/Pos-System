import { describe, expect, it } from "vitest";
import {
  createProductSchema,
  updateProductSchema,
} from "../../../../server/validators/product.schema";

describe("product schemas", () => {
  const validProduct = {
    name: "  Tea ",
    sku: "TEA-001",
    price: 12.5,
    costPrice: 8,
    categoryId: "category-1",
  };

  it("trims product text and defaults products to active", () => {
    expect(createProductSchema.parse(validProduct)).toMatchObject({
      name: "Tea",
      sku: "TEA-001",
      isActive: true,
    });
  });

  it("rejects invalid SKU casing and prices with more than two decimals", () => {
    expect(
      createProductSchema.safeParse({ ...validProduct, sku: "tea-001" }).success,
    ).toBe(false);
    expect(
      createProductSchema.safeParse({ ...validProduct, price: 1.234 }).success,
    ).toBe(false);
  });

  it("requires an update to contain at least one valid field", () => {
    expect(updateProductSchema.safeParse({}).success).toBe(false);
    expect(updateProductSchema.parse({ isActive: false })).toEqual({
      isActive: false,
    });
  });
});
