import "server-only";

import { db } from "../../prisma/db";
import {
  createPurchase as createPurchaseRecord,
  findPurchaseByStore,
  findPurchases,
  updatePurchase as updatePurchaseRecord,
} from "../../repositories/inventory/purchase.repo";
import {
  createPurchaseLines,
  deletePurchaseLines,
  findPurchaseLines,
} from "../../repositories/inventory/purchase-item.repo";
import { findProductsByIds } from "../../repositories/catalog/product.repo";
import { findTaxRatesByIds } from "../../repositories/catalog/tax-rate.repo";
import { findSupplierById } from "../../repositories/catalog/supplier.repo";
import { findActiveStoreByIdForTenant } from "../../repositories/core/store.repo";
import type {
  CreatePurchaseInput,
  PurchaseItemInput,
  PurchaseQueryInput,
  UpdatePurchaseInput,
} from "../../validators/inventory/purchase.schema";
import AppError from "../../utils/error";
import { paiseForQuantity } from "../../utils/decimal";
import { withDbErrors } from "../../utils/prisma-error";
import { withDbRetry } from "../../utils/db-retry";

const MAX_INT = 2_147_483_647;

const assertStore = async (storeId: string, tenantId: string) => {
  if (!(await findActiveStoreByIdForTenant(storeId, tenantId))) {
    throw new AppError("Store not found", 404);
  }
};

const assertSupplier = async (supplierId: string | null | undefined, tenantId: string) => {
  if (!supplierId) return;
  const supplier = await findSupplierById(supplierId, tenantId);
  if (!supplier || !supplier.isActive) throw new AppError("Supplier not found", 400);
};

const prepareLines = async (items: PurchaseItemInput[], tenantId: string) => {
  const products = await findProductsByIds(items.map((item) => item.productId), tenantId);
  const productById = new Map(products.map((product) => [product.id, product]));
  for (const item of items) {
    if (!productById.has(item.productId)) {
      throw new AppError("One or more products are unavailable", 400);
    }
  }

  const taxRates = await findTaxRatesByIds(
    [...new Set(products.map((product) => product.taxRateId))],
    tenantId,
  );
  const taxById = new Map(taxRates.map((rate) => [rate.id, rate]));

  let subtotal = 0;
  let taxTotal = 0;
  let lineDiscountTotal = 0;
  const lines = items.map((item) => {
    const product = productById.get(item.productId)!;
    const taxRate = taxById.get(product.taxRateId);
    if (!taxRate || !taxRate.isActive) {
      throw new AppError(`Tax rate unavailable for ${product.name}`, 409);
    }

    const baseBig = paiseForQuantity(item.unitCost, item.quantity);
    if (baseBig > BigInt(MAX_INT)) throw new AppError("Purchase amount is too large", 400);
    const base = Number(baseBig);
    const taxRateBps = item.taxRateBps ?? taxRate.rateBps;
    const taxAmount = item.taxAmount ?? Math.round((base * taxRateBps) / 10_000);
    const discountAmount = item.discountAmount ?? 0;
    const lineTotal = base + taxAmount - discountAmount;
    if (lineTotal < 0 || !Number.isSafeInteger(lineTotal) || lineTotal > MAX_INT) {
      throw new AppError("Invalid purchase line total", 400);
    }

    subtotal += base;
    taxTotal += taxAmount;
    lineDiscountTotal += discountAmount;
    return {
      tenantId,
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      quantity: item.quantity,
      unitCost: item.unitCost,
      taxRateBps,
      taxAmount,
      discountAmount,
      lineTotal,
      receivedQuantity: "0.000",
    };
  });

  return { lines, subtotal, taxTotal, lineDiscountTotal };
};

const getPurchaseWithItems = async (id: string, tenantId: string, storeId: string) => {
  const purchase = await findPurchaseByStore(id, tenantId, storeId);
  if (!purchase) throw new AppError("Purchase not found", 404);
  const items = await findPurchaseLines(id, tenantId);
  return { ...purchase, items };
};

export const getPurchase = getPurchaseWithItems;

export const listPurchases = async (
  tenantId: string,
  query: Partial<PurchaseQueryInput> = {},
) => {
  if (query.storeId) await assertStore(query.storeId, tenantId);
  if (query.supplierId) await assertSupplier(query.supplierId, tenantId);
  return findPurchases(tenantId, query);
};

export const createPurchase = async (
  data: CreatePurchaseInput,
  tenantId: string,
  actorId: string,
) => {
  await assertStore(data.storeId, tenantId);
  await assertSupplier(data.supplierId, tenantId);
  const prepared = await prepareLines(data.items, tenantId);
  const discount = prepared.lineDiscountTotal + (data.discount ?? 0);
  const total = prepared.subtotal + prepared.taxTotal - discount;
  const amountPaid = data.amountPaid ?? 0;
  if (
    total < 0 || total > MAX_INT || amountPaid > total ||
    prepared.subtotal > MAX_INT || prepared.taxTotal > MAX_INT || discount > MAX_INT
  ) {
    throw new AppError("Purchase totals are invalid or exceed the supported range", 400);
  }

  return withDbErrors(() =>
    withDbRetry(() => db.transaction(async (tx) => {
      const purchase = await createPurchaseRecord({
        tenantId,
        storeId: data.storeId,
        createdById: actorId,
        supplierId: data.supplierId,
        reference: data.reference,
        notes: data.notes,
        subtotal: prepared.subtotal,
        taxTotal: prepared.taxTotal,
        discount,
        total,
        amountPaid,
        status: "DRAFT",
      }, tx);
      const items = await createPurchaseLines(
        prepared.lines.map((line) => ({ ...line, purchaseId: purchase.id })),
        tx,
      );
      await tx.orm.public.AuditLog.create({
        tenantId,
        storeId: data.storeId,
        userId: actorId,
        deviceId: null,
        action: "purchase.created",
        entityType: "Purchase",
        entityId: purchase.id,
        metadata: { total, amountPaid, itemCount: items.length },
        ipAddress: null,
      });
      return { ...purchase, items };
    }, { isolationLevel: "Serializable" })),
  );
};

export const updatePurchase = async (
  id: string,
  tenantId: string,
  storeId: string,
  data: UpdatePurchaseInput,
) => {
  await assertStore(storeId, tenantId);
  const purchase = await findPurchaseByStore(id, tenantId, storeId);
  if (!purchase) throw new AppError("Purchase not found", 404);
  if (purchase.status !== "DRAFT") {
    throw new AppError("Only draft purchases can be edited", 409);
  }
  await assertSupplier(data.supplierId, tenantId);

  const prepared = data.items
    ? await prepareLines(data.items, tenantId)
    : null;
  const currentItems = prepared ? null : await findPurchaseLines(id, tenantId);
  const subtotal = prepared?.subtotal ?? purchase.subtotal;
  const taxTotal = prepared?.taxTotal ?? purchase.taxTotal;
  const lineDiscount = prepared?.lineDiscountTotal ?? currentItems!.reduce(
    (sum, item) => sum + item.discountAmount,
    0,
  );
  // Purchase.discount stores both line and document discounts.
  const documentDiscount = data.discount ?? Math.max(0, purchase.discount - lineDiscount);
  const discount = lineDiscount + documentDiscount;
  const total = subtotal + taxTotal - discount;
  const amountPaid = data.amountPaid ?? purchase.amountPaid;
  if (total < 0 || total > MAX_INT || amountPaid > total || discount > MAX_INT) {
    throw new AppError("Purchase totals are invalid or exceed the supported range", 400);
  }

  return withDbErrors(() =>
    withDbRetry(() => db.transaction(async (tx) => {
      const updated = await updatePurchaseRecord(id, tenantId, {
        supplierId: data.supplierId,
        reference: data.reference,
        notes: data.notes,
        subtotal,
        taxTotal,
        discount,
        total,
        amountPaid,
      }, tx);
      if (!updated) throw new AppError("Purchase not found", 404);
      if (prepared) {
        await deletePurchaseLines(id, tenantId, tx);
        const items = await createPurchaseLines(
          prepared.lines.map((line) => ({ ...line, purchaseId: id })),
          tx,
        );
        return { ...updated, items };
      }
      return { ...updated, items: currentItems };
    }, { isolationLevel: "Serializable" })),
  );
};
