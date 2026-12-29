import "server-only";

import { db } from "../../prisma/db";
import type { Tx } from "../../prisma/db";

const clientFor = (tx?: Tx) => tx ?? db;

const lockProduct = async (productId: string, tenantId: string, tx: Tx) => {
  // Serialize primary changes because the contract cannot express a partial unique index.
  await tx.orm.public.Product.where({ id: productId, tenantId })
    .forNoKeyUpdate()
    .first();
};

const clearPrimaryBarcodesLocked = async (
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

// Batch lookup for imports and create.
export const findBarcodesByCodes = async (codes: string[], tenantId: string) => {
  if (codes.length === 0) return [];

  return db.orm.public.ProductBarcode
    .where({ tenantId })
    .where((b) => b.code.in(codes))
    .all();
};

export const findBarcodesByProductIds = async (productIds: string[], tenantId: string) => {
  if (productIds.length === 0) return [];

  return db.orm.public.ProductBarcode
    .where({ tenantId })
    .where((barcode) => barcode.productId.in(productIds))
    .orderBy([(barcode) => barcode.createdAt.asc(), (barcode) => barcode.id.asc()])
    .all();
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
  await lockProduct(data.productId, tenantId, tx);
  if (data.isPrimary) {
    await clearPrimaryBarcodesLocked(data.productId, tenantId, tx);
  }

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
  await lockProduct(productId, tenantId, tx);
  await clearPrimaryBarcodesLocked(productId, tenantId, tx);
};

export const setPrimaryBarcode = async (
  id: string,
  tenantId: string,
  tx: Tx,
) => {
  const barcode = await findBarcodeById(id, tenantId, tx);
  if (!barcode) return null;

  await lockProduct(barcode.productId, tenantId, tx);
  await clearPrimaryBarcodesLocked(barcode.productId, tenantId, tx);

  return tx.orm.public.ProductBarcode
    .whereUnique({ id, tenantId })
    .update({ isPrimary: true });
};

const deleteBarcodeInTransaction = async (
  id: string,
  tenantId: string,
  tx: Tx,
) => {
  const initial = await findBarcodeById(id, tenantId, tx);
  if (!initial) return null;

  await lockProduct(initial.productId, tenantId, tx);
  const barcode = await findBarcodeById(id, tenantId, tx);
  if (!barcode) return null;

  const deleted = await tx.orm.public.ProductBarcode
    .whereUnique({ id, tenantId })
    .delete();

  if (barcode.isPrimary) {
    const remaining = await findBarcodesByProductId(
      barcode.productId,
      tenantId,
      tx,
    );
    const nextPrimary = remaining[0];

    if (nextPrimary) {
      await clearPrimaryBarcodesLocked(barcode.productId, tenantId, tx);
      await tx.orm.public.ProductBarcode
        .whereUnique({ id: nextPrimary.id, tenantId })
        .update({ isPrimary: true });
    }
  }

  return deleted;
};

export const deleteBarcode = async (
  id: string,
  tenantId: string,
  tx?: Tx,
) => {
  if (tx) return deleteBarcodeInTransaction(id, tenantId, tx);
  return db.transaction((transaction) =>
    deleteBarcodeInTransaction(id, tenantId, transaction),
  );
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

