import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../server/prisma/db", () => ({
  db: { transaction: vi.fn() },
}));

import type { Tx } from "../../../../server/prisma/db";
import {
  createBarcode,
  deleteBarcode,
  setPrimaryBarcode,
} from "../../../../server/repositories/catalog/product-barcode.repo";

const makeTx = (barcodeRows: { id: string }[] = []) => {
  const firstProduct = vi.fn().mockResolvedValue({ id: "product-1" });
  const forNoKeyUpdate = vi.fn().mockReturnValue({ first: firstProduct });
  const productWhere = vi.fn().mockReturnValue({ forNoKeyUpdate });

  const allPrimaryRows = vi.fn().mockResolvedValue(barcodeRows);
  const barcodeWhere = vi.fn().mockReturnValue({ all: allPrimaryRows });
  const firstBarcode = vi.fn().mockResolvedValue({
    id: "barcode-1",
    productId: "product-1",
  });
  const update = vi.fn().mockResolvedValue({ id: "barcode-1" });
  const deleteBarcode = vi.fn().mockResolvedValue({ id: "barcode-1" });
  const barcodeWhereUnique = vi
    .fn()
    .mockReturnValue({ first: firstBarcode, update, delete: deleteBarcode });
  const create = vi.fn().mockResolvedValue({ id: "barcode-new" });

  const tx = {
    orm: {
      public: {
        Product: { where: productWhere },
        ProductBarcode: {
          where: barcodeWhere,
          whereUnique: barcodeWhereUnique,
          create,
        },
      },
    },
  } as unknown as Tx;

  return {
    tx,
    firstBarcode,
    firstProduct,
    productWhere,
    forNoKeyUpdate,
    allPrimaryRows,
    barcodeWhere,
    barcodeWhereUnique,
    deleteBarcode,
    create,
    update,
  };
};

describe("product barcode repository primary changes", () => {
  it("locks the product and clears previous primaries before creating a primary barcode", async () => {
    const mocks = makeTx([{ id: "barcode-old" }]);

    await createBarcode(
      { code: "new-code", isPrimary: true, productId: "product-1" },
      "tenant-1",
      mocks.tx,
    );

    expect(mocks.productWhere).toHaveBeenCalledWith({
      id: "product-1",
      tenantId: "tenant-1",
    });
    expect(mocks.forNoKeyUpdate).toHaveBeenCalledOnce();
    expect(mocks.barcodeWhere).toHaveBeenCalledWith({
      productId: "product-1",
      tenantId: "tenant-1",
      isPrimary: true,
    });
    expect(mocks.firstProduct.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.allPrimaryRows.mock.invocationCallOrder[0],
    );
    expect(mocks.update).toHaveBeenCalledWith({ isPrimary: false });
    expect(mocks.create).toHaveBeenCalledWith({
      code: "new-code",
      isPrimary: true,
      productId: "product-1",
      tenantId: "tenant-1",
    });
  });

  it("serializes primary promotion and clears other primary rows", async () => {
    const mocks = makeTx([{ id: "barcode-old" }]);

    await setPrimaryBarcode("barcode-1", "tenant-1", mocks.tx);

    expect(mocks.productWhere).toHaveBeenCalledWith({
      id: "product-1",
      tenantId: "tenant-1",
    });
    expect(mocks.firstProduct.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.allPrimaryRows.mock.invocationCallOrder[0],
    );
    expect(mocks.update).toHaveBeenNthCalledWith(1, { isPrimary: false });
    expect(mocks.update).toHaveBeenNthCalledWith(2, { isPrimary: true });
  });

  it("promotes the oldest remaining barcode when deleting the primary", async () => {
    const mocks = makeTx();
    mocks.firstBarcode.mockResolvedValue({
      id: "barcode-primary",
      productId: "product-1",
      isPrimary: true,
    });
    mocks.allPrimaryRows
      .mockResolvedValueOnce([
        { id: "barcode-oldest", createdAt: new Date("2024-01-01") },
        { id: "barcode-newer", createdAt: new Date("2024-02-01") },
      ])
      .mockResolvedValueOnce([]);

    await deleteBarcode("barcode-primary", "tenant-1", mocks.tx);

    expect(mocks.deleteBarcode).toHaveBeenCalledOnce();
    expect(mocks.update).toHaveBeenCalledWith({ isPrimary: true });
    expect(mocks.barcodeWhereUnique).toHaveBeenLastCalledWith({
      id: "barcode-oldest",
      tenantId: "tenant-1",
    });
  });
});
