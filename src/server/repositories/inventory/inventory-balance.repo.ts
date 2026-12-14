import "server-only";

import { db } from "../../prisma/db";
import type { Tx } from "../../prisma/db";
import { fromMilli, toMilli } from "../../utils/decimal";

const clientFor = (tx?: Tx) => tx ?? db;

// @@unique([storeId, productId]) has no tenantId, so verify the tenant after.
export const findBalance = async (
  storeId: string,
  productId: string,
  tenantId: string,
  tx?: Tx,
) => {
  const row = await clientFor(tx).orm.public.InventoryBalance
    .whereUnique({ storeId, productId })
    .first();

  return row && row.tenantId === tenantId ? row : null;
};

export const findBalancesByStore = async (storeId: string, tenantId: string) => {
  return db.orm.public.InventoryBalance.where({ tenantId, storeId }).all();
};

export const findBalanceForUpdate = async (
  storeId: string,
  productId: string,
  tenantId: string,
  tx: Tx,
) => {
  const where = { tenantId, storeId, productId };
  let balance = await tx.orm.public.InventoryBalance
    .where(where)
    .forUpdate()
    .first();

  if (balance) return balance;

  // Serialize first-time balance creation for this product, then recheck.
  await tx.orm.public.Product.where({ id: productId, tenantId })
    .forNoKeyUpdate()
    .first();

  balance = await tx.orm.public.InventoryBalance
    .where(where)
    .forUpdate()
    .first();
  return balance;
};

// Adds `delta` to the balance, creating the row on first use.
// Returns applied = false (and changes nothing) if the result would be
// negative and negatives aren't allowed.
export const applyBalanceDelta = async (
  input: {
    storeId: string;
    productId: string;
    delta: string;
    allowNegative: boolean;
  },
  tenantId: string,
  tx: Tx,
) => {
  const existing = await findBalanceForUpdate(
    input.storeId,
    input.productId,
    tenantId,
    tx,
  );

  const current = existing ? toMilli(existing.onHand) : 0n;
  const next = current + toMilli(input.delta);

  if (next < 0n && !input.allowNegative) {
    return { applied: false, onHand: fromMilli(current) };
  }

  if (existing) {
    await tx.orm.public.InventoryBalance
      .whereUnique({ id: existing.id, tenantId })
      .update({ onHand: fromMilli(next) });
  } else {
    await tx.orm.public.InventoryBalance.create({
      tenantId,
      storeId: input.storeId,
      productId: input.productId,
      onHand: fromMilli(next),
    });
  }

  return { applied: true, onHand: fromMilli(next) };
};

const updateReorderLevel = async (
  storeId: string,
  productId: string,
  tenantId: string,
  reorderLevel: string | null,
  tx: Tx,
) => {
  const existing = await findBalanceForUpdate(storeId, productId, tenantId, tx);

  if (existing) {
    return tx.orm.public.InventoryBalance
      .whereUnique({ id: existing.id, tenantId })
      .update({ reorderLevel });
  }

  return tx.orm.public.InventoryBalance.create({
    tenantId,
    storeId,
    productId,
    onHand: "0.000",
    reorderLevel,
  });
};

// Sets or clears the low-stock threshold, creating a zero balance if needed.
export const setReorderLevel = (
  storeId: string,
  productId: string,
  tenantId: string,
  reorderLevel: string | null,
  tx?: Tx,
) => {
  if (tx) {
    return updateReorderLevel(storeId, productId, tenantId, reorderLevel, tx);
  }

  return db.transaction((transaction) =>
    updateReorderLevel(storeId, productId, tenantId, reorderLevel, transaction),
  );
};

// Used by reconcile only: force the balance to a known-correct value.
const updateOnHand = async (
  storeId: string,
  productId: string,
  tenantId: string,
  onHand: string,
  tx: Tx,
) => {
  const existing = await findBalanceForUpdate(storeId, productId, tenantId, tx);

  if (existing) {
    return tx.orm.public.InventoryBalance
      .whereUnique({ id: existing.id, tenantId })
      .update({ onHand });
  }

  return tx.orm.public.InventoryBalance.create({
    tenantId,
    storeId,
    productId,
    onHand,
  });
};

export const setOnHand = (
  storeId: string,
  productId: string,
  tenantId: string,
  onHand: string,
  tx?: Tx,
) => {
  if (tx) return updateOnHand(storeId, productId, tenantId, onHand, tx);

  return db.transaction((transaction) =>
    updateOnHand(storeId, productId, tenantId, onHand, transaction),
  );
};
