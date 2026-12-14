import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../server/prisma/db", () => ({
  db: { transaction: vi.fn() },
}));

import type { Tx } from "../../../../server/prisma/db";
import { applyBalanceDelta } from "../../../../server/repositories/inventory/inventory-balance.repo";

const makeTx = (balances: ({ id: string; onHand: string } | null)[]) => {
  const firstBalance = vi.fn();
  for (const balance of balances) {
    firstBalance.mockResolvedValueOnce(balance);
  }
  const forUpdate = vi.fn().mockReturnValue({ first: firstBalance });
  const inventoryWhere = vi.fn().mockReturnValue({ forUpdate });
  const update = vi.fn().mockResolvedValue({});
  const inventoryWhereUnique = vi.fn().mockReturnValue({ update });
  const create = vi.fn().mockResolvedValue({});

  const firstProduct = vi.fn().mockResolvedValue({ id: "product-1" });
  const forNoKeyUpdate = vi.fn().mockReturnValue({ first: firstProduct });
  const productWhere = vi.fn().mockReturnValue({ forNoKeyUpdate });

  const tx = {
    orm: {
      public: {
        InventoryBalance: {
          where: inventoryWhere,
          whereUnique: inventoryWhereUnique,
          create,
        },
        Product: { where: productWhere },
      },
    },
  } as unknown as Tx;

  return {
    tx,
    firstBalance,
    forUpdate,
    inventoryWhere,
    update,
    create,
    firstProduct,
    forNoKeyUpdate,
    productWhere,
  };
};

describe("inventory balance repository", () => {
  it("locks an existing balance before applying a delta", async () => {
    const mocks = makeTx([{ id: "balance-1", onHand: "2.000" }]);

    await expect(
      applyBalanceDelta(
        {
          storeId: "store-1",
          productId: "product-1",
          delta: "-0.500",
          allowNegative: false,
        },
        "tenant-1",
        mocks.tx,
      ),
    ).resolves.toEqual({ applied: true, onHand: "1.500" });

    expect(mocks.inventoryWhere).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      storeId: "store-1",
      productId: "product-1",
    });
    expect(mocks.forUpdate).toHaveBeenCalledOnce();
    expect(mocks.update).toHaveBeenCalledWith({ onHand: "1.500" });
    expect(mocks.forNoKeyUpdate).not.toHaveBeenCalled();
  });

  it("serializes first-time balance creation and rechecks after locking", async () => {
    const mocks = makeTx([null, null]);

    await expect(
      applyBalanceDelta(
        {
          storeId: "store-1",
          productId: "product-1",
          delta: "1.250",
          allowNegative: false,
        },
        "tenant-1",
        mocks.tx,
      ),
    ).resolves.toEqual({ applied: true, onHand: "1.250" });

    expect(mocks.productWhere).toHaveBeenCalledWith({
      id: "product-1",
      tenantId: "tenant-1",
    });
    expect(mocks.forNoKeyUpdate).toHaveBeenCalledOnce();
    expect(mocks.firstBalance).toHaveBeenCalledTimes(2);
    expect(mocks.firstProduct.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.firstBalance.mock.invocationCallOrder[1],
    );
    expect(mocks.create).toHaveBeenCalledWith({
      tenantId: "tenant-1",
      storeId: "store-1",
      productId: "product-1",
      onHand: "1.250",
    });
  });
});
