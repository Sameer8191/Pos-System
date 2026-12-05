import "server-only";

import { db } from "../prisma/db";
import type { Tx } from "../prisma/db";

const clientFor = (tx?: Tx) => tx ?? db;

export const findBarcodeById = async (
  id: string,
  tenantId: string,
  tx?: Tx,
) => {
  return clientFor(tx).orm.public.ProductBarcode.whereUnique({
    id,
    tenantId,
  }).first();
};

export const findBarcodeByCode = async (code: string, tenantId: string) => {
  return db.orm.public.ProductBarcode.whereUnique({
    tenantId,
    code,
  }).first();
};

// Batch lookup for imports and create. Filters in memory, so swap in an `in`
// filter if your ORM supports one.
export const findBarcodesByCodes = async (codes: string[], tenantId: string) => {
  if (codes.length === 0) return [];
  return db.orm.public.ProductBarcode.where({ tenantId })
    .where((barcode) => barcode.code.in(codes)).all();
};

export const findBarcodeByIdForProduct = async (
  id: string,
  productId: string,
  tenantId: string,
) => {
  const barcode = await findBarcodeById(id, tenantId);
  return barcode && barcode.productId === productId ? barcode : null;
};

// Oldest first, so "promote the next barcode" is predictable.
export const findBarcodesByProductId = async (
  productId: string,
  tenantId: string,
  tx?: Tx,
) => {
  const rows = await clientFor(tx).orm.public.ProductBarcode
    .where({ productId, tenantId })
    .all();

  return [...rows].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );
};

export const createBarcode = async (
  data: {
    code: string;
    isPrimary?: boolean;
    productId: string;
  },
  tenantId: string,
  tx: Tx,
) => {
  return tx.orm.public.ProductBarcode.create({
    ...data,
    tenantId,
  });
};

export const clearPrimaryBarcodes = async (
  productId: string,
  tenantId: string,
  tx: Tx,
) => {
  const barcodes = await tx.orm.public.ProductBarcode
    .where({ productId, tenantId, isPrimary: true })
    .all();

  for (const barcode of barcodes) {
    await tx.orm.public.ProductBarcode
      .whereUnique({ id: barcode.id, tenantId })
      .update({ isPrimary: false });
  }
};

export const setPrimaryBarcode = async (
  id: string,
  tenantId: string,
  tx: Tx,
) => {
  return tx.orm.public.ProductBarcode
    .whereUnique({ id, tenantId })
    .update({ isPrimary: true });
};

export const deleteBarcode = async (
  id: string,
  tenantId: string,
  tx?: Tx,
) => {
  const client = clientFor(tx);

  const barcode = await client.orm.public.ProductBarcode
    .whereUnique({ id, tenantId })
    .first();

  if (!barcode) return null;

  return client.orm.public.ProductBarcode
    .whereUnique({ id, tenantId })
    .delete();
};

export const deleteBarcodesByProductId = async (
  productId: string,
  tenantId: string,
  tx: Tx,
) => {
  const barcodes = await tx.orm.public.ProductBarcode
    .where({ productId, tenantId })
    .all();

  for (const barcode of barcodes) {
    await tx.orm.public.ProductBarcode
      .whereUnique({ id: barcode.id, tenantId })
      .delete();
  }
};
