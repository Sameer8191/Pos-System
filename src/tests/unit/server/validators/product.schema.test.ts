import { describe, expect, it } from "vitest";
import {
  createProductSchema,
  updateProductSchema,
} from "../../../../server/validators/catalog/product.schema";

describe("product schemas", () => {
  const validProduct = {
    name: "  Tea ",
    sku: "TEA-001",
    mrp: 1_250,
    sellingPrice: 1_000,
    purchasePrice: 800,
    categoryId: "cccccccccccccccccccccccc",
    unitId: "aaaaaaaaaaaaaaaaaaaaaaaa",
    taxRateId: "bbbbbbbbbbbbbbbbbbbbbbbb",
  };

  it("trims product text and leaves model-defaulted fields out of parsed input", () => {
    expect(createProductSchema.parse(validProduct)).toMatchObject({
      name: "Tea",
      sku: "TEA-001",
    });
    expect(createProductSchema.parse(validProduct)).not.toHaveProperty("isActive");
  });

  it("normalizes SKU casing and rejects money values outside Prisma Int paise", () => {
    expect(
      createProductSchema.parse({ ...validProduct, sku: "tea-001" }).sku,
    ).toBe("TEA-001");
    expect(
      createProductSchema.safeParse({ ...validProduct, mrp: 1.234 }).success,
    ).toBe(false);
    expect(
      createProductSchema.safeParse({ ...validProduct, mrp: 2_147_483_648 }).success,
    ).toBe(false);
  });

  it("requires an update to contain at least one valid field", () => {
    expect(updateProductSchema.safeParse({}).success).toBe(false);
    expect(updateProductSchema.parse({ isActive: false })).toEqual({
      isActive: false,
    });
  });
});
