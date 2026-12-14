import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const productModel = vi.hoisted(() => ({
  where: vi.fn(),
}));

vi.mock("../../../../server/prisma/db", () => ({
  db: { orm: { public: { Product: productModel } } },
}));

import {
  findProductBySku,
  findProductsByIds,
  findTrackedProducts,
} from "../../../../server/repositories/catalog/product.repo";

const query = {
  first: vi.fn(),
  all: vi.fn(),
  where: vi.fn(),
  orderBy: vi.fn(),
};

describe("product repository active filters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    query.first.mockResolvedValue(null);
    query.all.mockResolvedValue([]);
    query.where.mockReturnValue(query);
    query.orderBy.mockReturnValue(query);
    productModel.where.mockReturnValue(query);
  });

  it("only finds active, non-deleted products by SKU", async () => {
    await findProductBySku("SKU-1", "tenant-1");

    expect(productModel.where).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      sku: "SKU-1",
      isActive: true,
      deletedAt: null,
    });
  });

  it("only returns active, non-deleted products for ID batches", async () => {
    await findProductsByIds(["product-1"], "tenant-1");

    expect(productModel.where).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      isActive: true,
      deletedAt: null,
    });
  });

  it("only returns active, non-deleted tracked products", async () => {
    await findTrackedProducts("tenant-1");

    expect(productModel.where).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      isActive: true,
      deletedAt: null,
      trackStock: true,
    });
  });
});
