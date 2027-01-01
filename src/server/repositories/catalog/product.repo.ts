import "server-only";

import { db } from "../../prisma/db";
import type { Tx } from "../../prisma/db";
import { or } from "@prisma/orm-postgres/orm-client";

import type {
  CreateProductInput,
  UpdateProductInput,
} from "../../validators/catalog/product.schema";

const clientFor = (tx?: Tx) => tx ?? db;

export type ProductListOptions = {
  skip: number;
  take: number;
  search?: string;
};

// Paginated search runs in PostgreSQL so response work stays bounded by the page size.
export const findProductsByTenantId = async (
  tenantId: string,
  { skip, take, search }: ProductListOptions,
) => {
  const base = db.orm.public.Product.where({ tenantId, deletedAt: null });
  const query = search
    ? base.where((p) => {
      const pattern = `${search.replace(/[\\%_]/g, "\\$&")}%`;
      return or(
        p.name.ilike(pattern),
        p.sku.eq(search),
        p.barcodes.some((barcode) => barcode.code.eq(search)),
      );
    })
    : base;

  const [items, count] = await Promise.all([
    query.orderBy([(p) => p.name.asc(), (p) => p.id.asc()])
      .limit(take).offset(skip).all(),
    query.aggregate((a) => ({ total: a.count() })),
  ]);

  return {
    items,
    total: count.total,
  };
};

export const findProductById = async (id: string, tenantId: string) => {
  const product = await db.orm.public.Product.whereUnique({
    id,
    tenantId,
  }).first();

  if (!product || product.deletedAt !== null) {
    return null;
  }

  return product;
};

// Active, non-deleted product by SKU.
export const findProductBySku = async (sku: string, tenantId: string) => {
  return db.orm.public.Product.where({
    tenantId,
    sku,
    isActive: true,
    deletedAt: null,
  }).first();
};

// Batch SKU lookup for imports. This deliberately includes soft-deleted rows,
// because they still occupy @@unique([tenantId, sku]). Products deleted before
// the SKU-rename fix would otherwise pass validation and then fail on insert.
export const findProductsBySkus = async (skus: string[], tenantId: string) => {
  if (skus.length === 0) return [];
  return db.orm.public.Product.where({ tenantId })
    .where((p) => p.sku.in(skus)).all();
};

export const createProduct = async (
  data: Omit<CreateProductInput, "barcodes">,
  tenantId: string,
  tx: Tx,
) => {
  return tx.orm.public.Product.create({
    ...data,
    tenantId,
  });
};

export const updateProduct = async (
  id: string,
  tenantId: string,
  data: UpdateProductInput,
  tx?: Tx,
) => {
  return clientFor(tx).orm.public.Product
    .whereUnique({ id, tenantId })
    .update(data);
};

// Soft delete. Pass tx when called inside a transaction.
export const deleteProduct = async (
  id: string,
  tenantId: string,
  tx?: Tx,
) => {
  const client = clientFor(tx);

  const product = await client.orm.public.Product
    .whereUnique({ id, tenantId })
    .first();

  if (!product || product.deletedAt !== null) {
    return null;
  }

  return client.orm.public.Product.whereUnique({ id, tenantId }).update({
    deletedAt: new Date(),
  });
};

// Active products matching the given IDs.
export const findProductsByIds = async (ids: string[], tenantId: string) => {
  if (ids.length === 0) return [];

  return db.orm.public.Product
    .where({ tenantId, isActive: true, deletedAt: null })
    .where((p) => p.id.in(ids))
    .all();
};

// Active products that track stock (for the stock screen, including zero stock).
export const findTrackedProducts = async (tenantId: string) => {
  return db.orm.public.Product
    .where({ tenantId, isActive: true, deletedAt: null, trackStock: true })
    .orderBy([(p) => p.name.asc(), (p) => p.id.asc()])
    .all();
};

export const findTrackedProductsPage = async (
  tenantId: string,
  { skip, take, search, ids }: ProductListOptions & { ids?: string[] },
) => {
  let query = db.orm.public.Product.where({
    tenantId, isActive: true, deletedAt: null, trackStock: true,
  });
  if (ids) query = query.where((product) => product.id.in(ids));
  if (search) {
    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    query = query.where((product) => or(
      product.name.like(pattern),
      product.sku.like(pattern),
    ));
  }
  const [items, count] = await Promise.all([
    query.orderBy([(product) => product.name.asc(), (product) => product.id.asc()])
      .limit(take).offset(skip).all(),
    query.aggregate((aggregate) => ({ total: aggregate.count() })),
  ]);
  return { items, total: count.total };
};
