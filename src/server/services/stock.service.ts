import "server-only";
import { db } from "../prisma/db";
import type { StockAdjustmentInput } from "../validators/stock.schema";
import AppError from "../utils/error";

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
  const delta = data.adjustmentType === "IN" ? data.quantity : -data.quantity;
  const nextOnHand = (balance?.onHand ?? 0) + delta;
  if (nextOnHand < 0) throw new AppError("Adjustment would make stock negative", 409);

  if (balance) {
    await tx.orm.public.InventoryBalance.whereUnique({ id: balance.id }).update({
      onHand: nextOnHand,
    });
  } else {
    await tx.orm.public.InventoryBalance.create({
      tenantId,
      storeId: store.id,
      productId: product.id,
      onHand: nextOnHand,
    });
  }

  const ledger = await tx.orm.public.StockLedger.create({
    tenantId,
    storeId: store.id,
    productId: product.id,
    actorId,
    saleId: null,
    quantityDelta: delta,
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
      quantityDelta: delta,
      previousOnHand: balance?.onHand ?? 0,
      nextOnHand,
      reason: data.reason,
      note: data.note ?? null,
    },
    ipAddress: null,
  });

  return { ledger, onHand: nextOnHand };
}, { isolationLevel: "Serializable" });
