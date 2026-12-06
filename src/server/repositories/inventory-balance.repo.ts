import "server-only";

import { db } from "../prisma/db";
import type { Tx } from "../prisma/db";
import { fromMilli, toMilli } from "../utils/decimal";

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

// Adds `delta` to the balance, creating the row on first use.
// Returns applied = false (and changes nothing) if the result would be
// negative and negatives aren't allowed.
//
// THE ONE FUNCTION TO MAKE ATOMIC. This is read-modify-write, so two
// transactions touching the same product at the same moment can lose an update.
// Replace the body with a single statement if your ORM allows raw SQL:
//   INSERT INTO "InventoryBalance" (id, "tenantId", "storeId", "productId", "onHand")
//   VALUES ($1, $2, $3, $4, $5)
//   ON CONFLICT ("storeId", "productId")
//   DO UPDATE SET "onHand" = "InventoryBalance"."onHand" + EXCLUDED."onHand"
//   WHERE $6 OR "InventoryBalance"."onHand" + EXCLUDED."onHand" >= 0
//   RETURNING "onHand";
// (no row returned = would have gone negative)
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
  const existing = await findBalance(input.storeId, input.productId, tenantId, tx);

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

// Sets or clears the low-stock threshold, creating a zero balance if needed.
export const setReorderLevel = async (
  storeId: string,
  productId: string,
  tenantId: string,
  reorderLevel: string | null,
  tx?: Tx,
) => {
  const client = clientFor(tx);
  const existing = await findBalance(storeId, productId, tenantId, tx);

  if (existing) {
    return client.orm.public.InventoryBalance
      .whereUnique({ id: existing.id, tenantId })
      .update({ reorderLevel });
  }

  return client.orm.public.InventoryBalance.create({
    tenantId,
    storeId,
    productId,
    onHand: "0.000",
    reorderLevel,
  });
};

// Used by reconcile only: force the balance to a known-correct value.
export const setOnHand = async (
  storeId: string,
  productId: string,
  tenantId: string,
  onHand: string,
  tx?: Tx,
) => {
  const client = clientFor(tx);
  const existing = await findBalance(storeId, productId, tenantId, tx);

  if (existing) {
    return client.orm.public.InventoryBalance
      .whereUnique({ id: existing.id, tenantId })
      .update({ onHand });
  }

  return client.orm.public.InventoryBalance.create({
    tenantId,
    storeId,
    productId,
    onHand,
  });
};