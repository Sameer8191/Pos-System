import "server-only";
import { db, type Tx } from "../../prisma/db";

export type StoreProductOverride = {
  sellingPriceOverride?: number | null;
  isAvailable?: boolean;
};

export const findStoreProduct = (tenantId: string, storeId: string, productId: string) =>
  db.orm.public.StoreProduct.whereUnique({ storeId, productId }).where({ tenantId }).first();

export const findStoreProducts = (tenantId: string, storeId: string, productIds: string[]) =>
  productIds.length
    ? db.orm.public.StoreProduct.where({ tenantId, storeId }).where((row) => row.productId.in(productIds)).all()
    : Promise.resolve([]);

export const findUnavailableStoreProductIds = async (tenantId: string, storeId: string) =>
  (await db.orm.public.StoreProduct.where({ tenantId, storeId, isAvailable: false }).all())
    .map((row) => row.productId);

export const saveStoreProduct = async (
  tenantId: string,
  storeId: string,
  productId: string,
  data: StoreProductOverride,
  tx: Tx,
) => {
  const existing = await tx.orm.public.StoreProduct.whereUnique({ storeId, productId }).where({ tenantId }).first();
  if (existing) return tx.orm.public.StoreProduct.whereUnique({ storeId, productId }).where({ tenantId }).update(data);
  return tx.orm.public.StoreProduct.create({ tenantId, storeId, productId, ...data });
};
