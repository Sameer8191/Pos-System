
import "client-only";

import {
  localDb,
  type LocalSale,
  type LocalOutbox,
  type OfflineSaleSyncInput,
} from "../db/local-db";

// ============================================
// Types
// ============================================

export type CreateOfflineSaleInput = Omit<
  LocalSale,
  | "id"
  | "invoiceNumber"
  | "status"
  | "createdAt"
  | "syncedAt"
> & { syncInput: OfflineSaleSyncInput };

export interface CreateOfflineSaleResult {
  sale: LocalSale;
  outboxOperation: LocalOutbox;
}

// ============================================
// Generate offline identifiers
// ============================================

function generateOfflineSaleId(): string {
  if (
    typeof crypto === "undefined" ||
    typeof crypto.randomUUID !== "function"
  ) {
    throw new Error(
      "Secure UUID generation is not available.",
    );
  }

  return crypto.randomUUID();
}

function generateOfflineInvoiceReference(
  saleId: string,
): string {
  return `OFF-${saleId}`;
}

// ============================================
// Validate sale input
// ============================================

function validateOfflineSaleInput(
  input: CreateOfflineSaleInput,
): void {
  if (!input.tenantId.trim()) {
    throw new Error("Tenant ID is required.");
  }

  if (!input.storeId.trim()) {
    throw new Error("Store ID is required.");
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error(
      "An offline sale must contain at least one item.",
    );
  }

  const amounts = [
    input.subtotal,
    input.discount,
    input.taxAmount,
    input.totalAmount,
  ];

  for (const amount of amounts) {
    if (
      !Number.isSafeInteger(amount) ||
      amount < 0
    ) {
      throw new Error(
        "Sale amounts must be non-negative safe integers in paise.",
      );
    }
  }
}

// ============================================
// Create offline sale
// ============================================

export async function createOfflineSale(
  input: CreateOfflineSaleInput,
): Promise<CreateOfflineSaleResult> {
  validateOfflineSaleInput(input);

  const saleId = generateOfflineSaleId();
  const now = Date.now();

  // Temporary local reference.
  // This is NOT an official GST invoice number.
  const invoiceNumber =
    generateOfflineInvoiceReference(saleId);

  const { syncInput, ...localSaleInput } = input;
  const sale: LocalSale = {
    ...localSaleInput,

    id: saleId,
    invoiceNumber,

    // Matches findPendingLocalSales().
    status: "COMPLETED",

    createdAt: now,
    syncedAt: null,
  };

  const outboxOperation: LocalOutbox = {
    id: generateOfflineSaleId(),

    tenantId: sale.tenantId,
    storeId: sale.storeId,

    operation: "CREATE",
    entityType: "SALE",
    entityId: sale.id,

    payload: {
      ...syncInput,
      storeId: sale.storeId,
      items: syncInput.items.map(({ productId, quantity }) => ({ productId, quantity })),
      offlineSnapshot: {
        saleAt: now,
        items: syncInput.items.map(({ productId, unitPrice, taxRateBps, taxInclusive, priceProof }) => ({
          productId, unitPrice, taxRateBps, taxInclusive, priceProof,
        })),
      },
    },

    status: "PENDING",
    attempts: 0,

    createdAt: now,
    updatedAt: now,
  };

  // Save the sale and sync operation atomically.
  await localDb.transaction(
    "rw",
    localDb.sales,
    localDb.outbox,
    async () => {
      await localDb.sales.add(sale);
      await localDb.outbox.add(outboxOperation);
    },
  );

  return {
    sale,
    outboxOperation,
  };
}

// ============================================
// Find offline sale
// ============================================

export async function getOfflineSale(
  tenantId: string,
  storeId: string,
  saleId: string,
): Promise<LocalSale | undefined> {
  return localDb.sales
    .where("id")
    .equals(saleId)
    .filter(
      (sale) =>
        sale.tenantId === tenantId &&
        sale.storeId === storeId,
    )
    .first();
}

// ============================================
// Get unsynchronized offline sales
// ============================================

export async function getUnsynchronizedOfflineSales(
  tenantId: string,
  storeId: string,
): Promise<LocalSale[]> {
  return localDb.sales
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (sale) =>
        sale.storeId === storeId &&
        sale.status === "COMPLETED" &&
        sale.syncedAt === null,
    )
    .sortBy("createdAt");
}

// ============================================
// Mark offline sale as synchronized
// ============================================

export async function markOfflineSaleAsSynced(
  tenantId: string,
  storeId: string,
  saleId: string,
): Promise<void> {
  const now = Date.now();

  await localDb.sales
    .where("id")
    .equals(saleId)
    .filter(
      (sale) =>
        sale.tenantId === tenantId &&
        sale.storeId === storeId,
    )
    .modify({
      syncedAt: now,
    });
}
