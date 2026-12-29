import "client-only";

import { localDb, type LocalProduct, type LocalSale } from "../db/local-db";
import { saveLocalProducts } from "../repositories/product.local.repo";

export type ServerSyncChange = {
  id: string;
  entityType: string;
  entityId: string;
  operation: string;
  payload: unknown;
  createdAt: string;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

function asLocalSale(payload: Record<string, unknown>, tenantId: string, storeId: string): LocalSale | null {
  if (typeof payload.id !== "string" || typeof payload.createdAt !== "number") return null;
  if (!Array.isArray(payload.items) || typeof payload.subtotal !== "number" ||
      typeof payload.discount !== "number" || typeof payload.taxAmount !== "number" ||
      typeof payload.totalAmount !== "number") return null;
  const status = payload.status === "VOIDED" || payload.status === "VOID"
    ? "VOIDED"
    : payload.status === "REFUNDED" || payload.status === "PARTIALLY_REFUNDED" || payload.status === "COMPLETED"
      ? payload.status
      : null;
  if (!status) return null;
  return {
    id: payload.id,
    tenantId,
    storeId,
    invoiceNumber: typeof payload.invoiceNumber === "string" ? payload.invoiceNumber : null,
    items: payload.items,
    subtotal: payload.subtotal,
    discount: payload.discount,
    taxAmount: payload.taxAmount,
    totalAmount: payload.totalAmount,
    status,
    createdAt: payload.createdAt,
    syncedAt: Date.now(),
  };
}

export async function applyServerChanges(changes: ServerSyncChange[], tenantId: string, storeId: string): Promise<void> {
  await localDb.transaction("rw", localDb.sales, localDb.products, async () => {
    for (const change of changes) {
      const payload = asRecord(change.payload);
      if (!payload) continue;

      if (change.entityType === "SALE") {
        if (change.operation === "UPDATE" && typeof payload.id === "string") {
          const existing = await localDb.sales.get(payload.id);
          if (existing) {
            const status = payload.status === "VOIDED" || payload.status === "VOID"
              ? "VOIDED"
              : payload.status === "REFUNDED" || payload.status === "PARTIALLY_REFUNDED" || payload.status === "COMPLETED"
                ? payload.status
                : null;
            if (status) await localDb.sales.update(payload.id, { status, syncedAt: Date.now() });
          }
          continue;
        }
        const sale = asLocalSale(payload, tenantId, storeId);
        if (!sale) continue;
        await localDb.sales.put(sale);
      }

      // Inventory and payment changes remain available through their sync
      // cursors, but this client database has no corresponding tables yet.
    }
  });
}

export async function reconcileSyncedSale(
  operationId: string,
  saleId: string,
  invoiceNumber: string | null,
  tenantId: string,
  storeId: string,
): Promise<void> {
  await localDb.transaction("rw", localDb.sales, localDb.outbox, async () => {
    const local = await localDb.sales.get(operationId);
    if (!local || local.tenantId !== tenantId || local.storeId !== storeId) return;
    await localDb.sales.delete(operationId);
    await localDb.sales.put({ ...local, id: saleId, invoiceNumber, syncedAt: Date.now() });
    const pending = await localDb.outbox
      .where("tenantId").equals(tenantId)
      .filter((operation) => operation.storeId === storeId)
      .toArray();
    for (const operation of pending) {
      const payload = asRecord(operation.payload);
      if (payload?.saleId !== operationId) continue;
      await localDb.outbox.update(operation.id, {
        payload: { ...payload, saleId },
        updatedAt: Date.now(),
      });
    }
  });
}

export async function refreshLocalProductCatalog(tenantId: string, storeId: string): Promise<void> {
  const products: LocalProduct[] = [];
  let page = 1;
  let total = Number.POSITIVE_INFINITY;
  while (products.length < total) {
    const query = new URLSearchParams({ storeId, page: String(page), limit: "100" });
    const response = await fetch(`/api/products?${query}`, { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) throw new Error(`Product catalog sync failed (${response.status})`);
    const body = await response.json() as {
      success?: boolean;
      data?: { items?: Record<string, unknown>[]; total?: number };
    };
    if (!body.success || !body.data || !Array.isArray(body.data.items)) throw new Error("Invalid product catalog response");
    total = body.data.total ?? 0;
    for (const item of body.data.items) {
      if (typeof item.id !== "string" || typeof item.name !== "string" || typeof item.sku !== "string") continue;
      const updatedAt = typeof item.updatedAt === "number"
        ? item.updatedAt
        : typeof item.updatedAt === "string" ? Date.parse(item.updatedAt) : Date.now();
      const barcodes = Array.isArray(item.barcodes) ? item.barcodes : [];
      const primaryBarcode = barcodes.find((barcode) => {
        const record = asRecord(barcode);
        return record?.isPrimary === true;
      });
      const barcodeRecord = asRecord(primaryBarcode);
      const taxRate = asRecord(item.taxRate);
      products.push({
        id: item.id,
        tenantId,
        storeId,
        name: item.name,
        sku: item.sku,
        barcode: typeof barcodeRecord?.code === "string" ? barcodeRecord.code : null,
        price: typeof item.sellingPrice === "number" ? item.sellingPrice : 0,
        taxRate: typeof taxRate?.rateBps === "number" ? taxRate.rateBps : 0,
        taxInclusive: item.taxInclusive === true,
        offlinePriceProof: typeof item.offlinePriceProof === "string" ? item.offlinePriceProof : null,
        isActive: item.isActive === true,
        updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
        syncedAt: Date.now(),
      });
    }
    if (body.data.items.length === 0) break;
    page++;
  }
  await saveLocalProducts(products, tenantId, storeId);
}
