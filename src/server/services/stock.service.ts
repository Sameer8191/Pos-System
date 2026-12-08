import "server-only";
import { db } from "../prisma/db";
import type { StockAdjustmentInput } from "../validators/stock.schema";
import AppError from "../utils/error";
import { fromMilli, toMilli } from "../utils/decimal";

export const adjustStock = async (
  data: StockAdjustmentInput,
  tenantId: string,
  actorId: string,
) => db.transaction(async (tx) => {
  const store = await tx.orm.public.Store.where({
    id: data.storeId,
    tenantId,
    isActive: true,
    deletedAt: null,
  }).first();
  if (!store) throw new AppError("Store not found", 404);

  const product = await tx.orm.public.Product.where({
    id: data.productId,
    tenantId,
    isActive: true,
    deletedAt: null,
  }).first();
  if (!product) throw new AppError("Product not found", 404);
  if (!product.trackStock) throw new AppError("Stock tracking is disabled for this product", 409);

  const balance = await tx.orm.public.InventoryBalance.where({
    tenantId,
    storeId: store.id,
    productId: product.id,
  }).first();
  const delta = BigInt(data.quantity) * 1000n * (data.adjustmentType === "IN" ? 1n : -1n);
  const previousOnHand = balance ? toMilli(balance.onHand) : 0n;
  const nextOnHand = previousOnHand + delta;
  if (nextOnHand < 0n) throw new AppError("Adjustment would make stock negative", 409);
  const deltaValue = fromMilli(delta);
  const previousOnHandValue = fromMilli(previousOnHand);
  const nextOnHandValue = fromMilli(nextOnHand);

  if (balance) {
    await tx.orm.public.InventoryBalance.whereUnique({ id: balance.id }).update({
      onHand: nextOnHandValue,
    });
  } else {
    await tx.orm.public.InventoryBalance.create({
      tenantId,
      storeId: store.id,
      productId: product.id,
      onHand: nextOnHandValue,
    });
  }

  const ledger = await tx.orm.public.StockLedger.create({
    tenantId,
    storeId: store.id,
    productId: product.id,
    actorId,
    saleId: null,
    quantityDelta: deltaValue,
    reason: data.reason,
    note: data.note ?? null,
  });

  await tx.orm.public.AuditLog.create({
    tenantId,
    storeId: store.id,
    userId: actorId,
    deviceId: null,
    action: "stock.adjust",
    entityType: "Product",
    entityId: product.id,
    metadata: {
      quantityDelta: deltaValue,
      previousOnHand: previousOnHandValue,
      nextOnHand: nextOnHandValue,
      reason: data.reason,
      note: data.note ?? null,
    },
    ipAddress: null,
  });

  return { ledger, onHand: nextOnHandValue };
}, { isolationLevel: "Serializable" });
