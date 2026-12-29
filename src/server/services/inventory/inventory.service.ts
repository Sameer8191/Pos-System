import "server-only";

import { db, type DbClient } from "../../prisma/db";
import type { Tx } from "../../prisma/db";

import {
  findProductsByIds,
  findTrackedProductsPage,
} from "../../repositories/catalog/product.repo";
import { findUnitsByIds } from "../../repositories/catalog/unit.repo";

import {
  applyBalanceDelta,
  findBalance,
  findBalanceForUpdate,
  setOnHand,
  setReorderLevel,
} from "../../repositories/inventory/inventory-balance.repo";
import {
  createLedgerEntry,
  findLedgerByClientRefs,
  findLedgerPage,
  sumLedgerQuantity,
} from "../../repositories/inventory/stock-ledger.repo";

import type {
  AdjustStockInput,
  InventoryBalanceQuery,
  LedgerReason,
  OpeningStockInput,
  ReceiveStockInput,
  StockCountInput,
  StockLedgerQuery,
  UpdateReorderLevelInput,
} from "../../validators/inventory/inventory.schema";

import AppError from "../../utils/error";
import { withDbErrors } from "../../utils/prisma-error";
import { withDbRetry } from "../../utils/db-retry";
import { fromMilli, hasFraction, toMilli } from "../../utils/decimal";
import { addNotificationJob } from "../../queues/producers";
import { WORKER_JOB_NAMES } from "../../queues";
import { logger } from "../../utils/logger";

// in the imports: replace findStoreById with the new one
import { findActiveStoreByIdForTenant } from "../../repositories/core/store.repo";
import { createWebhookDeliveries } from "../webhooks/webhook.service";

export const enqueueLowStockAlerts = async (
  tenantId: string,
  storeId: string,
  productIds: string[],
  sourceId: string,
) => {
  const uniqueProductIds = [...new Set(productIds)];
  for (const productId of uniqueProductIds) {
    try {
      const balance = await db.orm.public.InventoryBalance.where({ tenantId, storeId, productId }).first();
      if (!balance || balance.reorderLevel === null || toMilli(balance.onHand) > toMilli(balance.reorderLevel)) continue;
      await addNotificationJob(
        WORKER_JOB_NAMES.LOW_STOCK_ALERT,
        { tenantId, storeId, productId },
        { jobId: `low-${sourceId}-${productId}` },
      );
    } catch (error) {
      logger.error({ err: error, tenantId, storeId, productId }, "Could not enqueue low-stock alert");
    }
  }
};

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

export type MovementInput = {
  storeId: string;
  productId: string;
  quantityDelta: string;
  reason: LedgerReason;
  note?: string;
  unitCost?: number;
  clientRef?: string;
  occurredAt?: Date;
  saleId?: string;
  goodsReceiptLineId?: string;
  purchaseReturnLineId?: string;
  allowNegative?: boolean; // only synced offline sales may set this
  label?: string; // product name, used in error messages
};

const assertStore = async (storeId: string, tenantId: string) => {
  const store = await findActiveStoreByIdForTenant(storeId, tenantId);
  if (!store) throw new AppError("Store not found", 400);
};

// Loads active, stock-tracked products and their units for validation.
const loadStockable = async (productIds: string[], tenantId: string) => {
  const products = await findProductsByIds(productIds, tenantId);
  const units = await findUnitsByIds(
    [...new Set(products.map((p) => p.unitId))],
    tenantId,
  );

  const unitMap = new Map(units.map((u) => [u.id, u]));
  const productMap = new Map(products.map((p) => [p.id, p]));

  for (const id of productIds) {
    const product = productMap.get(id);
    if (!product) throw new AppError("Product not found", 400);
    if (!product.trackStock) {
      throw new AppError(`${product.name} does not track stock`, 400);
    }
  }

  return { productMap, unitMap };
};

// Whole-number units (pcs, box) cannot take fractional quantities.
const assertQuantityAllowed = (
  product: { name: string; unitId: string },
  unitMap: Map<string, { allowDecimal: boolean }>,
  quantity: string,
) => {
  const unit = unitMap.get(product.unitId);
  if (unit && !unit.allowDecimal && hasFraction(quantity)) {
    throw new AppError(
      `${product.name} cannot have fractional quantities`,
      400,
    );
  }
};

// Returns ledger rows already stored for these idempotency keys, if any.
// A batch is written in one transaction, so if one key exists they all do.
const findDuplicate = async (
  clientRefs: string[],
  tenantId: string,
  movements: MovementInput[],
  client: DbClient | Tx = db,
) => {
  const existing = await findLedgerByClientRefs(clientRefs, tenantId, client);
  if (existing.length === 0) return null;
  const byRef = new Map(existing.map((entry) => [entry.clientRef, entry]));
  const matches = existing.length === clientRefs.length && movements.every((movement) => {
    if (!movement.clientRef) return false;
    const saved = byRef.get(movement.clientRef);
    return saved && saved.storeId === movement.storeId &&
      saved.productId === movement.productId &&
      toMilli(saved.quantityDelta) === toMilli(movement.quantityDelta) &&
      saved.reason === movement.reason &&
      (saved.note ?? null) === (movement.note ?? null) &&
      (saved.unitCost ?? null) === (movement.unitCost ?? null) &&
      (movement.occurredAt === undefined ||
        saved.occurredAt.getTime() === movement.occurredAt.getTime());
  });
  if (!matches) throw new AppError("Inventory client reference has already been used with a different payload", 409);
  return existing;
};

/* -------------------------------------------------------------------------- */
/*  Core: one movement = one ledger row + one balance change                  */
/* -------------------------------------------------------------------------- */

// The ONLY place that changes stock. Checkout will call this too, with
// allowNegative for synced offline sales. Always run it inside a transaction.
export const recordMovements = async (
  entries: MovementInput[],
  tenantId: string,
  actorId: string,
  tx: Tx,
) => {
  const results = [];
  const orderedEntries = [...entries].sort((a, b) =>
    a.storeId.localeCompare(b.storeId) || a.productId.localeCompare(b.productId),
  );

  for (const entry of orderedEntries) {
    const balance = await applyBalanceDelta(
      {
        storeId: entry.storeId,
        productId: entry.productId,
        delta: entry.quantityDelta,
        allowNegative: entry.allowNegative ?? false,
      },
      tenantId,
      tx,
    );

    if (!balance.applied) {
      throw new AppError(
        `Insufficient stock for ${entry.label ?? "product"} (available: ${balance.onHand})`,
        409,
      );
    }

    const ledgerEntry = await createLedgerEntry(
        {
          storeId: entry.storeId,
          productId: entry.productId,
          quantityDelta: entry.quantityDelta,
          reason: entry.reason,
          note: entry.note,
          unitCost: entry.unitCost,
          clientRef: entry.clientRef,
          occurredAt: entry.occurredAt,
          saleId: entry.saleId,
          goodsReceiptLineId: entry.goodsReceiptLineId,
          purchaseReturnLineId: entry.purchaseReturnLineId,
          actorId,
        },
        tenantId,
        tx,
      );
    results.push(ledgerEntry);
    await tx.orm.public.SyncChange.create({
      tenantId,
      storeId: entry.storeId,
      entityType: "INVENTORY",
      entityId: ledgerEntry.id,
      operation: "APPEND",
      payload: {
        id: ledgerEntry.id,
        tenantId,
        storeId: ledgerEntry.storeId,
        productId: ledgerEntry.productId,
        quantityDelta: ledgerEntry.quantityDelta,
        reason: ledgerEntry.reason,
        note: ledgerEntry.note,
        clientRef: ledgerEntry.clientRef,
        occurredAt: ledgerEntry.occurredAt.toISOString(),
        createdAt: ledgerEntry.createdAt.toISOString(),
      },
    });
  }

  if (results.length > 0) {
    await createWebhookDeliveries(tx, tenantId, "stock.changed", {
      storeId: results[0].storeId,
      changes: results.map((row) => ({
        id: row.id,
        productId: row.productId,
        quantityDelta: row.quantityDelta,
        reason: row.reason,
        occurredAt: row.occurredAt.toISOString(),
      })),
    });
  }

  return results;
};

/* -------------------------------------------------------------------------- */
/*  Receive / opening stock                                                   */
/* -------------------------------------------------------------------------- */

const addStock = async (
  data: ReceiveStockInput | OpeningStockInput,
  reason: "PURCHASE" | "OPENING_STOCK",
  tenantId: string,
  actorId: string,
) => {
  await assertStore(data.storeId, tenantId);

  // One idempotency key per line: `${clientRef}-${index}`.
  const refFor = (index: number) =>
    data.clientRef ? `${data.clientRef}-${index}` : undefined;

  const { productMap, unitMap } = await loadStockable(
    data.items.map((i) => i.productId),
    tenantId,
  );

  const movements: MovementInput[] = data.items.map((item, index) => {
    const product = productMap.get(item.productId)!;
    assertQuantityAllowed(product, unitMap, item.quantity);

    return {
      storeId: data.storeId,
      productId: item.productId,
      quantityDelta: item.quantity,
      reason,
      note: data.note,
      unitCost: item.unitCost,
      clientRef: refFor(index),
      occurredAt: "occurredAt" in data ? data.occurredAt : undefined,
      label: product.name,
    };
  });

  const result = await withDbErrors(() =>
    withDbRetry(() =>
      db.transaction(async (tx) => {
        if (data.clientRef) {
          const duplicate = await findDuplicate(data.items.map((_, i) => refFor(i) as string), tenantId, movements, tx);
          if (duplicate) return { entries: duplicate, duplicate: true };
        }
        if (reason === "OPENING_STOCK") {
          const existingHistory = await tx.orm.public.StockLedger.where({
            tenantId,
            storeId: data.storeId,
          }).where((entry) => entry.productId.in(data.items.map((item) => item.productId))).first();
          if (existingHistory) {
            throw new AppError("Opening stock can only be recorded before a product has stock history in this store", 409);
          }
        }
        return { entries: await recordMovements(movements, tenantId, actorId, tx), duplicate: false };
      }, { isolationLevel: "Serializable" }),
    ),
  );

  if (!result.duplicate) await enqueueLowStockAlerts(tenantId, data.storeId, data.items.map((item) => item.productId), result.entries[0]?.id ?? "stock-receive");

  return result;
};

export const receiveStock = (
  data: ReceiveStockInput,
  tenantId: string,
  actorId: string,
) => addStock(data, "PURCHASE", tenantId, actorId);

export const setOpeningStock = (
  data: OpeningStockInput,
  tenantId: string,
  actorId: string,
) => addStock(data, "OPENING_STOCK", tenantId, actorId);

/* -------------------------------------------------------------------------- */
/*  Manual adjustment and stock count                                         */
/* -------------------------------------------------------------------------- */

export const adjustStock = async (
  data: AdjustStockInput,
  tenantId: string,
  actorId: string,
  options: { enqueueAlerts?: boolean } = {},
) => {
  await assertStore(data.storeId, tenantId);

  const { productMap, unitMap } = await loadStockable(
    [data.productId],
    tenantId,
  );
  const product = productMap.get(data.productId)!;
  assertQuantityAllowed(product, unitMap, data.quantityDelta);
  const movement: MovementInput = {
    storeId: data.storeId, productId: data.productId,
    quantityDelta: data.quantityDelta, reason: data.reason,
    note: data.note, clientRef: data.clientRef, occurredAt: data.occurredAt,
    label: product.name,
  };
  // Manual removals can't take stock below zero.
  const result = await withDbErrors(() =>
    withDbRetry(() =>
      db.transaction(async (tx) => {
        if (data.clientRef) {
          const duplicate = await findDuplicate([data.clientRef], tenantId, [movement], tx);
          if (duplicate) return { entries: duplicate, duplicate: true };
        }
        return { entries: await recordMovements([movement], tenantId, actorId, tx), duplicate: false };
      }),
    ),
  );

  if (!result.duplicate && options.enqueueAlerts !== false) {
    await enqueueLowStockAlerts(tenantId, data.storeId, [data.productId], result.entries[0]?.id ?? "stock-adjustment");
  }

  return result;
};

// The user enters the physically counted quantity. The ledger row records the
// difference, so history shows what the count changed.
export const countStock = async (
  data: StockCountInput,
  tenantId: string,
  actorId: string,
) => {
  await assertStore(data.storeId, tenantId);

  const { productMap, unitMap } = await loadStockable(
    [data.productId],
    tenantId,
  );
  const product = productMap.get(data.productId)!;
  assertQuantityAllowed(product, unitMap, data.countedQuantity);

  if (data.clientRef) {
    const duplicate = await findLedgerByClientRefs([data.clientRef], tenantId);
    if (duplicate.length) {
      const saved = duplicate[0];
      const priorOnHand = toMilli(await sumLedgerQuantity(tenantId, {
        storeId: data.storeId,
        productId: data.productId,
        createdBefore: saved.createdAt,
      }));
      if (saved.storeId !== data.storeId || saved.productId !== data.productId ||
          saved.reason !== "STOCK_COUNT_ADJUSTMENT" ||
          (saved.note ?? null) !== (data.note ?? null) ||
          toMilli(saved.quantityDelta) !== toMilli(data.countedQuantity) - priorOnHand) {
        throw new AppError("Inventory client reference has already been used with a different payload", 409);
      }
      return { entries: duplicate, duplicate: true, unchanged: false };
    }
  }

  const result = await withDbErrors(() =>
    withDbRetry(() => db.transaction(async (tx) => {
      const balance = await findBalanceForUpdate(
        data.storeId,
        data.productId,
        tenantId,
        tx,
      );
      const current = balance ? toMilli(balance.onHand) : 0n;
      const difference = toMilli(data.countedQuantity) - current;

      const entries = await recordMovements(
        [
          {
            storeId: data.storeId,
            productId: data.productId,
            // Keep a zero-delta ledger row so successful unchanged counts are
            // idempotent and a retry can never become a later adjustment.
            quantityDelta: fromMilli(difference),
            reason: "STOCK_COUNT_ADJUSTMENT",
            note: data.note,
            clientRef: data.clientRef,
            label: product.name,
          },
        ],
        tenantId,
        actorId,
        tx,
      );

      return { entries, duplicate: false, unchanged: difference === 0n };
    })),
  );
  if (!result.duplicate) {
    await enqueueLowStockAlerts(tenantId, data.storeId, [data.productId], result.entries[0]?.id ?? "stock-count");
  }
  return result;
};

export const updateReorderLevel = async (
  data: UpdateReorderLevelInput,
  tenantId: string,
) => {
  await assertStore(data.storeId, tenantId);

  const { productMap, unitMap } = await loadStockable(
    [data.productId],
    tenantId,
  );
  if (data.reorderLevel !== null) {
    assertQuantityAllowed(
      productMap.get(data.productId)!,
      unitMap,
      data.reorderLevel,
    );
  }

  const result = await withDbErrors(() =>
    withDbRetry(() =>
      setReorderLevel(
        data.storeId,
        data.productId,
        tenantId,
        data.reorderLevel,
      ),
    ),
  );
  await enqueueLowStockAlerts(tenantId, data.storeId, [data.productId], `reorder-${data.productId}-${Date.now()}`);
  return result;
};

/* -------------------------------------------------------------------------- */
/*  Reads                                                                     */
/* -------------------------------------------------------------------------- */

// Every stock-tracked product in the store, including those with no balance row
// (zero stock). Search, ordering and paging happen in PostgreSQL.
export const getBalances = async (
  query: InventoryBalanceQuery,
  tenantId: string,
) => {
  await assertStore(query.storeId, tenantId);

  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 20));

  const search = query.search?.trim();
  const lowIds = query.lowStockOnly
    ? (await db.orm.public.InventoryBalance
      .where({ tenantId, storeId: query.storeId })
      .where((balance) => balance.reorderLevel.isNotNull())
      .where((balance) => balance.onHand.lte(balance.reorderLevel))
      .select("productId").all()).map((balance) => balance.productId)
    : undefined;
  const productsPage = await findTrackedProductsPage(tenantId, {
    skip: (page - 1) * limit, take: limit, search,
    ...(lowIds !== undefined && { ids: lowIds }),
  });
  const balances = productsPage.items.length
    ? await db.orm.public.InventoryBalance.where({ tenantId, storeId: query.storeId })
      .where((balance) => balance.productId.in(productsPage.items.map((product) => product.id))).all()
    : [];

  const balanceMap = new Map(balances.map((b) => [b.productId, b]));
  const rows = productsPage.items.map((p) => {
      const balance = balanceMap.get(p.id);
      const onHand = balance?.onHand ?? "0.000";
      const reorderLevel = balance?.reorderLevel ?? null;
      const isLow =
        reorderLevel !== null && toMilli(onHand) <= toMilli(reorderLevel);

      return {
        productId: p.id,
        name: p.name,
        sku: p.sku,
        onHand,
        reorderLevel,
        isLow,
      };
    });

  return {
    items: rows,
    total: productsPage.total,
    page,
    limit,
  };
};

// Movement history, newest first. `from` and `to` filter on occurredAt.
export const getLedger = async (query: StockLedgerQuery, tenantId: string) => {
  if (query.storeId) await assertStore(query.storeId, tenantId);

  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(100, Math.max(1, query.limit ?? 20));

  const { items, total } = await findLedgerPage(
    tenantId,
    {
      storeId: query.storeId,
      productId: query.productId,
      reason: query.reason,
      from: query.from,
      to: query.to,
    },
    { skip: (page - 1) * limit, take: limit },
  );

  return { items, total, page, limit };
};

/* -------------------------------------------------------------------------- */
/*  Reconcile (admin safety net)                                              */
/* -------------------------------------------------------------------------- */

// The ledger is the source of truth. This recomputes a balance from it and fixes
// the cached value if the two ever drift apart.
export const reconcileBalance = async (
  storeId: string,
  productId: string,
  tenantId: string,
) => {
  await assertStore(storeId, tenantId);

  return withDbRetry(() => db.transaction(async (tx) => {
    // Movements lock this same balance (or its product row before the first
    // balance exists), so the ledger sum and correction cannot miss a movement.
    await findBalanceForUpdate(storeId, productId, tenantId, tx);
    const expected = toMilli(await sumLedgerQuantity(
      tenantId,
      { storeId, productId },
      tx,
    ));

    const balance = await findBalance(storeId, productId, tenantId, tx);
    const current = balance ? toMilli(balance.onHand) : 0n;

    if (current === expected) {
      return { corrected: false, onHand: fromMilli(current) };
    }

    await setOnHand(storeId, productId, tenantId, fromMilli(expected), tx);

    return {
      corrected: true,
      before: fromMilli(current),
      onHand: fromMilli(expected),
    };
  }));
};
