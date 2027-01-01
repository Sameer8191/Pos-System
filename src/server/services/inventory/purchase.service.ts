import "server-only";

import { createHash } from "node:crypto";
import { db } from "../../prisma/db";
import {
  createPurchase as createPurchaseRecord,
  findPurchaseByStore,
  findPurchases,
  updatePurchaseIfStatus,
} from "../../repositories/inventory/purchase.repo";
import {
  createPurchaseLines,
  deletePurchaseLines,
  findPurchaseLines,
} from "../../repositories/inventory/purchase-item.repo";
import { findProductsByIds } from "../../repositories/catalog/product.repo";
import { findUnitsByIds } from "../../repositories/catalog/unit.repo";
import { findTaxRatesByIds } from "../../repositories/catalog/tax-rate.repo";
import { findSupplierById } from "../../repositories/catalog/supplier.repo";
import { findActiveStoreByIdForTenant } from "../../repositories/core/store.repo";
import type {
  CreatePurchaseInput,
  PurchaseItemInput,
  PurchaseQueryInput,
  UpdatePurchaseInput,
  ReceivePurchaseInput,
  ReturnPurchaseInput,
  SupplierPaymentInput,
} from "../../validators/inventory/purchase.schema";
import AppError from "../../utils/error";
import {
  fromMilli,
  hasFraction,
  paiseForQuantity,
  toMilli,
} from "../../utils/decimal";
import { recordMovements } from "./inventory.service";
import { withDbErrors } from "../../utils/prisma-error";
import { withDbRetry } from "../../utils/db-retry";
import { lockOpenShiftByStore } from "../../repositories/operations/shift.repo";
import { createCashTransaction } from "../../repositories/operations/cash-transaction.repo";

const MAX_INT = 2_147_483_647;

const assertStore = async (storeId: string, tenantId: string) => {
  if (!(await findActiveStoreByIdForTenant(storeId, tenantId))) {
    throw new AppError("Store not found", 404);
  }
};

const assertSupplier = async (
  supplierId: string | null | undefined,
  tenantId: string,
) => {
  if (!supplierId) return;
  const supplier = await findSupplierById(supplierId, tenantId);
  if (!supplier || !supplier.isActive)
    throw new AppError("Supplier not found", 400);
};

const prepareLines = async (items: PurchaseItemInput[], tenantId: string) => {
  const products = await findProductsByIds(
    items.map((item) => item.productId),
    tenantId,
  );
  const productById = new Map(products.map((product) => [product.id, product]));
  for (const item of items) {
    if (!productById.has(item.productId)) {
      throw new AppError("One or more products are unavailable", 400);
    }
  }
  const units = await findUnitsByIds(
    [...new Set(products.map((product) => product.unitId))],
    tenantId,
  );
  const unitById = new Map(units.map((unit) => [unit.id, unit]));
  for (const item of items) {
    const product = productById.get(item.productId)!;
    const unit = unitById.get(product.unitId);
    if (!unit) throw new AppError(`Unit unavailable for ${product.name}`, 409);
    if (!unit.allowDecimal && hasFraction(item.quantity)) {
      throw new AppError(
        `${product.name} cannot have fractional quantities`,
        400,
      );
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
    if (baseBig > BigInt(MAX_INT))
      throw new AppError("Purchase amount is too large", 400);
    const base = Number(baseBig);
    const taxRateBps = item.taxRateBps ?? taxRate.rateBps;
    if (taxRateBps !== taxRate.rateBps) {
      throw new AppError(`Tax rate does not match the configured rate for ${product.name}`, 400);
    }
    const taxAmount =
      item.taxAmount ?? Math.round((base * taxRateBps) / 10_000);
    if (Math.abs(taxAmount - Math.round((base * taxRateBps) / 10_000)) > 100) {
      throw new AppError("Tax amount does not match the tax rate", 400);
    }
    const discountAmount = item.discountAmount ?? 0;
    const lineTotal = base + taxAmount - discountAmount;
    if (
      lineTotal < 0 ||
      !Number.isSafeInteger(lineTotal) ||
      lineTotal > MAX_INT
    ) {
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

const getPurchaseWithItems = async (
  id: string,
  tenantId: string,
  storeId: string,
) => {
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
  const amountPaid = 0;
  if (
    total < 0 ||
    total > MAX_INT ||
    amountPaid > total ||
    prepared.subtotal > MAX_INT ||
    prepared.taxTotal > MAX_INT ||
    discount > MAX_INT
  ) {
    throw new AppError(
      "Purchase totals are invalid or exceed the supported range",
      400,
    );
  }

  return withDbErrors(() =>
    withDbRetry(() =>
      db.transaction(
        async (tx) => {
          const requestHash = createHash("sha256").update(JSON.stringify(data)).digest("hex");
          const existing = await tx.orm.public.Purchase.where({ tenantId, clientId: data.clientId }).first();
          if (existing) {
            if (existing.storeId !== data.storeId || existing.requestHash !== requestHash) {
              throw new AppError("Purchase client ID has already been used", 409);
            }
            return { ...existing, items: await findPurchaseLines(existing.id, tenantId, tx) };
          }
          const purchase = await createPurchaseRecord(
            {
              clientId: data.clientId,
              requestHash,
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
            },
            tx,
          );
          const items = await createPurchaseLines(
            prepared.lines.map((line) => ({
              ...line,
              purchaseId: purchase.id,
            })),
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
        },
        { isolationLevel: "Serializable" },
      ),
    ),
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

  const prepared = data.items ? await prepareLines(data.items, tenantId) : null;
  const oldItems = prepared ? await findPurchaseLines(id, tenantId) : null;
  const currentItems = prepared ? null : await findPurchaseLines(id, tenantId);
  const subtotal = prepared?.subtotal ?? purchase.subtotal;
  const taxTotal = prepared?.taxTotal ?? purchase.taxTotal;
  const lineDiscount =
    prepared?.lineDiscountTotal ??
    currentItems!.reduce((sum, item) => sum + item.discountAmount, 0);
  // Purchase.discount stores both line and document discounts.
  const documentDiscount =
    data.discount ?? Math.max(0, purchase.discount - (oldItems
      ? oldItems.reduce((sum, item) => sum + item.discountAmount, 0)
      : lineDiscount));
  const discount = lineDiscount + documentDiscount;
  const total = subtotal + taxTotal - discount;
  if (
    total < 0 ||
    total > MAX_INT ||
    discount > MAX_INT
  ) {
    throw new AppError(
      "Purchase totals are invalid or exceed the supported range",
      400,
    );
  }

  return withDbErrors(() =>
    withDbRetry(() =>
      db.transaction(
        async (tx) => {
          const updated = await updatePurchaseIfStatus(
            id,
            tenantId,
            "DRAFT",
            {
              supplierId: data.supplierId,
              reference: data.reference,
              notes: data.notes,
              subtotal,
              taxTotal,
              discount,
              total,
            },
            tx,
          );
          if (!updated) throw new AppError("Purchase changed or is no longer a draft", 409);
          if (updated.amountPaid > total) throw new AppError("Total cannot be less than the amount already paid", 409);
          if (prepared) {
            await deletePurchaseLines(id, tenantId, tx);
            const items = await createPurchaseLines(
              prepared.lines.map((line) => ({ ...line, purchaseId: id })),
              tx,
            );
            return { ...updated, items };
          }
          return { ...updated, items: currentItems };
        },
        { isolationLevel: "Serializable" },
      ),
    ),
  );
};

export const receivePurchase = async (
  id: string,
  data: ReceivePurchaseInput,
  tenantId: string,
  actorId: string,
) =>
  withDbErrors(() =>
    withDbRetry(() =>
      db.transaction(
        async (tx) => {
          const purchase = await tx.orm.public.Purchase.where({
            id,
            tenantId,
            storeId: data.storeId,
          })
            .forUpdate()
            .first();
          const requestHash = createHash("sha256").update(JSON.stringify({
            purchaseId: id,
            storeId: data.storeId,
            reference: data.reference ?? null,
            notes: data.notes ?? null,
            items: data.items,
          })).digest("hex");
          const existingReceipt = await tx.orm.public.GoodsReceipt.where({
            tenantId,
            clientId: data.clientId,
          }).first();
          if (existingReceipt) {
            if (existingReceipt.purchaseId !== id || existingReceipt.requestHash !== requestHash) {
              throw new AppError("Purchase receipt client ID has already been used with a different payload", 409);
            }
            const savedItems = await tx.orm.public.GoodsReceiptLine.where({
              tenantId,
              purchaseId: id,
              goodsReceiptId: existingReceipt.id,
            }).all();
            return {
              ...existingReceipt,
              purchase,
              items: savedItems.map((item) => ({
                purchaseLineId: item.purchaseLineId,
                quantity: item.quantity,
              })),
              duplicate: true,
            };
          }
          if (
            !purchase ||
            !["DRAFT", "PARTIALLY_RECEIVED"].includes(String(purchase.status))
          ) {
            throw new AppError("Purchase cannot be received", 409);
          }
          const lines = await tx.orm.public.PurchaseLine.where({
            purchaseId: id,
            tenantId,
          }).all();
          const lineMap = new Map(lines.map((line) => [line.id, line]));
          const selected = data.items.map((item) => {
            const line = lineMap.get(item.purchaseLineId);
            if (!line) throw new AppError("Purchase line not found", 404);
            const quantity = toMilli(item.quantity);
            const remaining =
              toMilli(line.quantity) - toMilli(line.receivedQuantity);
            if (quantity > remaining)
              throw new AppError(
                "Received quantity exceeds the outstanding purchase quantity",
                400,
              );
            return {
              item,
              line,
              quantity,
              nextReceived: fromMilli(
                toMilli(line.receivedQuantity) + quantity,
              ),
            };
          });
          const receiveProductIds = [...new Set(selected.map(({ line }) => line.productId))];
          const products = await tx.orm.public.Product.where({ tenantId, deletedAt: null })
            .where((product) => product.id.in(receiveProductIds)).all();
          const productMap = new Map(
            products.map((product) => [product.id, product]),
          );
          const units = await findUnitsByIds(
            [...new Set(products.map((product) => product.unitId))],
            tenantId,
          );
          const unitMap = new Map(units.map((unit) => [unit.id, unit]));
          for (const { item, line } of selected) {
            const product = productMap.get(line.productId);
            const unit = product && unitMap.get(product.unitId);
            if (!product || !unit || !product.trackStock)
              throw new AppError(
                "Purchase product is no longer stockable",
                409,
              );
            if (!unit.allowDecimal && hasFraction(item.quantity))
              throw new AppError(
                `${line.productName} cannot have fractional quantities`,
                400,
              );
          }
          const receipt = await tx.orm.public.GoodsReceipt.create({
            tenantId,
            purchaseId: id,
            clientId: data.clientId,
            requestHash,
            reference: data.reference ?? null,
            notes: data.notes ?? null,
            receivedAt: new Date(),
          });
          const movements = [];
          for (const { item, line, nextReceived } of selected) {
            const receiptLine = await tx.orm.public.GoodsReceiptLine.create({
              tenantId,
              purchaseId: id,
              goodsReceiptId: receipt.id,
              purchaseLineId: line.id,
              quantity: item.quantity,
              acceptedQuantity: item.quantity,
              rejectedQuantity: "0.000",
            });
            const updatedLine = await tx.orm.public.PurchaseLine.where({
              id: line.id,
              tenantId,
            }).update({ receivedQuantity: nextReceived });
            if (!updatedLine)
              throw new AppError("Purchase line changed concurrently", 409);
            movements.push({
              storeId: data.storeId,
              productId: line.productId,
              quantityDelta: item.quantity,
              reason: "PURCHASE" as const,
              unitCost: line.unitCost,
              goodsReceiptLineId: receiptLine.id,
              label: line.productName,
            });
          }
          await recordMovements(movements, tenantId, actorId, tx);
          const fullyReceived = lines.every((line) => {
            const changed = selected.find((entry) => entry.line.id === line.id);
            return (
              toMilli(changed?.nextReceived ?? line.receivedQuantity) >=
              toMilli(line.quantity)
            );
          });
          const updatedPurchase = await tx.orm.public.Purchase.where({
            id,
            tenantId,
            storeId: data.storeId,
            status: purchase.status,
          }).update({
            status: fullyReceived ? "RECEIVED" : "PARTIALLY_RECEIVED",
            receivedAt: fullyReceived ? new Date() : purchase.receivedAt,
          });
          if (!updatedPurchase)
            throw new AppError("Purchase changed concurrently", 409);
          await tx.orm.public.AuditLog.create({
            tenantId,
            storeId: data.storeId,
            userId: actorId,
            deviceId: null,
            action: "purchase.received",
            entityType: "GoodsReceipt",
            entityId: receipt.id,
            metadata: {
              purchaseId: id,
              itemCount: selected.length,
              status: updatedPurchase.status,
            },
            ipAddress: null,
          });
          return {
            ...receipt,
            purchase: updatedPurchase,
            duplicate: false,
            items: selected.map(({ item, line }) => ({
              purchaseLineId: line.id,
              quantity: item.quantity,
            })),
          };
        },
        { isolationLevel: "Serializable" },
      ),
    ),
  );

export const returnPurchase = async (
  id: string,
  data: ReturnPurchaseInput,
  tenantId: string,
  actorId: string,
) =>
  withDbErrors(() =>
    withDbRetry(() =>
      db.transaction(
        async (tx) => {
          const purchase = await tx.orm.public.Purchase.where({
            id,
            tenantId,
            storeId: data.storeId,
          })
            .forUpdate()
            .first();
          const requestHash = createHash("sha256").update(JSON.stringify({
            purchaseId: id,
            storeId: data.storeId,
            reference: data.reference ?? null,
            reason: data.reason,
            items: data.items,
          })).digest("hex");
          const existingReturn = await tx.orm.public.PurchaseReturn.where({
            tenantId,
            clientId: data.clientId,
          }).first();
          if (existingReturn) {
            if (existingReturn.purchaseId !== id || existingReturn.requestHash !== requestHash) {
              throw new AppError("Purchase return client ID has already been used with a different payload", 409);
            }
            const savedItems = await tx.orm.public.PurchaseReturnLine.where({
              tenantId,
              purchaseId: id,
              purchaseReturnId: existingReturn.id,
            }).all();
            return {
              ...existingReturn,
              items: savedItems.map((item) => ({
                purchaseLineId: item.purchaseLineId,
                quantity: item.quantity,
                taxAmount: item.taxAmount,
                lineTotal: item.lineTotal,
              })),
              duplicate: true,
            };
          }
          if (
            !purchase ||
            !["PARTIALLY_RECEIVED", "RECEIVED"].includes(
              String(purchase.status),
            )
          ) {
            throw new AppError("Purchase cannot be returned", 409);
          }
          const lines = await tx.orm.public.PurchaseLine.where({
            purchaseId: id,
            tenantId,
          }).all();
          const selectedIds = data.items.map((item) => item.purchaseLineId);
          const priorReturns = selectedIds.length
            ? await tx.orm.public.PurchaseReturnLine.where({
                purchaseId: id,
                tenantId,
              })
                .where((line) => line.purchaseLineId.in(selectedIds))
                .all()
            : [];
          const returnedByLine = new Map<string, bigint>();
          const returnedValueByLine = new Map<string, number>();
          const returnedTaxByLine = new Map<string, number>();
          for (const line of priorReturns) {
            returnedByLine.set(
              line.purchaseLineId,
              (returnedByLine.get(line.purchaseLineId) ?? 0n) +
                toMilli(line.quantity),
            );
            returnedValueByLine.set(
              line.purchaseLineId,
              (returnedValueByLine.get(line.purchaseLineId) ?? 0) +
                line.lineTotal,
            );
            returnedTaxByLine.set(
              line.purchaseLineId,
              (returnedTaxByLine.get(line.purchaseLineId) ?? 0) +
                line.taxAmount,
            );
          }
          const lineMap = new Map(lines.map((line) => [line.id, line]));
          const lineDiscountTotal = lines.reduce((sum, line) => sum + line.discountAmount, 0);
          const documentDiscount = Math.max(0, purchase.discount - lineDiscountTotal);
          const discountBase = lines.reduce((sum, line) => sum + line.lineTotal, 0);
          const documentDiscountByLine = new Map<string, number>();
          let allocatedDiscount = 0;
          for (const [index, line] of lines.entries()) {
            const share = index === lines.length - 1
              ? documentDiscount - allocatedDiscount
              : discountBase > 0
                ? Number((BigInt(documentDiscount) * BigInt(line.lineTotal)) / BigInt(discountBase))
                : 0;
            documentDiscountByLine.set(line.id, share);
            allocatedDiscount += share;
          }
          const returnProductIds = [
            ...new Set(data.items
              .map((item) => lineMap.get(item.purchaseLineId)?.productId)
              .filter((value): value is string => Boolean(value))),
          ];
          const products = await tx.orm.public.Product.where({ tenantId, deletedAt: null })
            .where((product) => product.id.in(returnProductIds)).all();
          const productMap = new Map(
            products.map((product) => [product.id, product]),
          );
          const units = await findUnitsByIds(
            [...new Set(products.map((product) => product.unitId))],
            tenantId,
          );
          const unitMap = new Map(units.map((unit) => [unit.id, unit]));
          const selected = data.items.map((item) => {
            const line = lineMap.get(item.purchaseLineId);
            if (!line) throw new AppError("Purchase line not found", 404);
            const quantity = toMilli(item.quantity);
            if (
              quantity + (returnedByLine.get(line.id) ?? 0n) >
              toMilli(line.receivedQuantity)
            ) {
              throw new AppError(
                "Return quantity exceeds received quantity not already returned",
                400,
              );
            }
            const product = productMap.get(line.productId);
            const unit = product && unitMap.get(product.unitId);
            if (!product || !unit || !product.trackStock)
              throw new AppError(
                "Purchase product is no longer stockable",
                409,
              );
            if (!unit.allowDecimal && hasFraction(item.quantity))
              throw new AppError(
                `${line.productName} cannot have fractional quantities`,
                400,
              );
            const priorQuantity = returnedByLine.get(line.id) ?? 0n;
            const finalReturn =
              priorQuantity + quantity === toMilli(line.quantity) &&
              toMilli(line.receivedQuantity) === toMilli(line.quantity);
            const taxAmount = finalReturn
              ? line.taxAmount - (returnedTaxByLine.get(line.id) ?? 0)
              : Number(
                  (BigInt(line.taxAmount) * quantity) / toMilli(line.quantity),
                );
            const discountedLineTotal = line.lineTotal - (documentDiscountByLine.get(line.id) ?? 0);
            const lineTotal = finalReturn
              ? discountedLineTotal - (returnedValueByLine.get(line.id) ?? 0)
              : Number(
                  (BigInt(discountedLineTotal) * quantity) / toMilli(line.quantity),
                );
            return { item, line, taxAmount, lineTotal };
          });
          const total = selected.reduce(
            (sum, entry) => sum + entry.lineTotal,
            0,
          );
          if (!Number.isSafeInteger(total) || total > MAX_INT)
            throw new AppError("Purchase return amount is too large", 400);
          const purchaseReturn = await tx.orm.public.PurchaseReturn.create({
            tenantId,
            purchaseId: id,
            clientId: data.clientId,
            requestHash,
            reference: data.reference ?? null,
            reason: data.reason,
            total,
          });
          const movements = [];
          for (const { item, line, taxAmount, lineTotal } of selected) {
            const returnLine = await tx.orm.public.PurchaseReturnLine.create({
              tenantId,
              purchaseId: id,
              purchaseReturnId: purchaseReturn.id,
              purchaseLineId: line.id,
              quantity: item.quantity,
              unitCost: line.unitCost,
              taxAmount,
              lineTotal,
            });
            movements.push({
              storeId: data.storeId,
              productId: line.productId,
              quantityDelta: fromMilli(-toMilli(item.quantity)),
              reason: "PURCHASE_RETURN" as const,
              unitCost: line.unitCost,
              purchaseReturnLineId: returnLine.id,
              label: line.productName,
            });
          }
          await recordMovements(movements, tenantId, actorId, tx);
          await tx.orm.public.AuditLog.create({
            tenantId,
            storeId: data.storeId,
            userId: actorId,
            deviceId: null,
            action: "purchase.returned",
            entityType: "PurchaseReturn",
            entityId: purchaseReturn.id,
            metadata: { purchaseId: id, total, itemCount: selected.length },
            ipAddress: null,
          });
          return {
            ...purchaseReturn,
            duplicate: false,
            items: selected.map(({ item, line, taxAmount, lineTotal }) => ({
              purchaseLineId: line.id,
              quantity: item.quantity,
              taxAmount,
              lineTotal,
            })),
          };
        },
        { isolationLevel: "Serializable" },
      ),
    ),
  );

export const recordSupplierPayment = async (
  id: string,
  data: SupplierPaymentInput,
  tenantId: string,
  actorId: string,
) => withDbErrors(() => withDbRetry(() => db.transaction(async (tx) => {
  const existing = await tx.orm.public.SupplierPayment.where({
    tenantId,
    storeId: data.storeId,
    clientId: data.clientId,
  }).first();
  if (existing) {
    if (existing.purchaseId !== id || existing.amount !== data.amount ||
      existing.method !== data.method || existing.reference !== (data.reference ?? null)) {
      throw new AppError("Supplier payment client ID has already been used with a different payload", 409);
    }
    return { ...existing, duplicate: true };
  }
  const shift = data.method === "CASH"
    ? await lockOpenShiftByStore(tenantId, data.storeId, tx)
    : null;
  if (data.method === "CASH" && !shift) {
    throw new AppError("An open shift is required for cash supplier payments", 409);
  }
  const purchase = await tx.orm.public.Purchase.where({
    id,
    tenantId,
    storeId: data.storeId,
  }).forUpdate().first();
  if (!purchase || purchase.status === "CANCELLED") {
    throw new AppError("Purchase not found or cancelled", 409);
  }
  const returns = await tx.orm.public.PurchaseReturn.where({ tenantId, purchaseId: id }).select("total").all();
  const returnedTotal = returns.reduce((sum, entry) => sum + entry.total, 0);
  const outstanding = Math.max(0, purchase.total - returnedTotal - purchase.amountPaid);
  if (data.amount > outstanding) {
    throw new AppError("Payment exceeds the outstanding supplier balance", 400);
  }
  const payment = await tx.orm.public.SupplierPayment.create({
    tenantId,
    storeId: data.storeId,
    purchaseId: id,
    actorId,
    clientId: data.clientId,
    amount: data.amount,
    method: data.method,
    reference: data.reference ?? null,
  });
  const updated = await tx.orm.public.Purchase.where({
    id,
    tenantId,
    storeId: data.storeId,
    amountPaid: purchase.amountPaid,
  }).update({ amountPaid: purchase.amountPaid + data.amount });
  if (!updated) throw new AppError("Purchase changed while recording payment", 409);
  if (data.method === "CASH") {
    await createCashTransaction({
      tenantId,
      storeId: data.storeId,
      actorId,
      shiftId: shift!.id,
      amount: -data.amount,
      method: "CASH",
      sourceType: "PURCHASE_PAYMENT",
      sourceId: payment.id,
      idempotencyKey: `purchase-payment:${payment.id}:cash`,
      note: data.reference ?? "Supplier payment",
    }, tx);
  }
  await tx.orm.public.AuditLog.create({
    tenantId,
    storeId: data.storeId,
    userId: actorId,
    deviceId: null,
    action: "purchase.payment_recorded",
    entityType: "SupplierPayment",
    entityId: payment.id,
    idempotencyKey: data.clientId,
    metadata: { purchaseId: id, amount: data.amount, method: data.method },
    ipAddress: null,
  });
  return { ...payment, duplicate: false };
}, { isolationLevel: "Serializable" })));

export const cancelPurchase = async (
  id: string,
  tenantId: string,
  storeId: string,
  actorId: string,
) => withDbErrors(() => withDbRetry(() => db.transaction(async (tx) => {
  const purchase = await tx.orm.public.Purchase.where({ id, tenantId, storeId }).forUpdate().first();
  if (!purchase) throw new AppError("Purchase not found", 404);
  if (purchase.status === "CANCELLED") return purchase;
  if (purchase.status !== "DRAFT" || purchase.amountPaid > 0) {
    throw new AppError("Only unpaid draft purchases can be cancelled", 409);
  }
  const updated = await tx.orm.public.Purchase.where({ id, tenantId, storeId, status: "DRAFT", amountPaid: 0 }).update({ status: "CANCELLED" });
  if (!updated) throw new AppError("Purchase changed while cancelling", 409);
  await tx.orm.public.AuditLog.create({
    tenantId,
    storeId,
    userId: actorId,
    deviceId: null,
    action: "purchase.cancelled",
    entityType: "Purchase",
    entityId: id,
    metadata: { total: purchase.total },
    ipAddress: null,
  });
  return { ...purchase, status: "CANCELLED" as const };
}, { isolationLevel: "Serializable" })));
