
import Dexie, { type EntityTable } from "dexie";

export type LocalProduct = {
  id: string;
  tenantId: string;
  storeId: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  price: number;
  taxRate: number;
  taxInclusive: boolean;
  offlinePriceProof: string | null;
  isActive: boolean;
  updatedAt: number;
  syncedAt: number | null;
};

export type LocalSale = {
  id: string;
  tenantId: string;
  storeId: string;
  invoiceNumber: string | null;
  items: unknown[];
  subtotal: number;
  discount: number;
  taxAmount: number;
  totalAmount: number;
  status: "PENDING" | "COMPLETED" | "VOIDED" | "PARTIALLY_REFUNDED" | "REFUNDED";
  createdAt: number;
  syncedAt: number | null;
};

export type OfflineSaleSyncInput = {
  terminalId?: string;
  items: { productId: string; quantity: string; unitPrice: number; taxRateBps: number; taxInclusive: boolean; priceProof: string }[];
  customerId?: string;
  discount: number;
  paymentMethod: "CASH" | "CARD" | "UPI" | "CREDIT" | "WALLET" | "OTHER";
  amountPaid: number;
  payments?: {
    method: "CASH" | "CARD" | "UPI" | "WALLET" | "OTHER";
    amount: number;
    tendered?: number;
    reference?: string;
  }[];
  notes?: string;
};

export type LocalOutbox = {
  id: string;
  tenantId: string;
  storeId: string;
  operation: string;
  entityType: string;
  entityId: string;
  payload: unknown;
  status: "PENDING" | "PROCESSING" | "FAILED" | "CONFLICT";
  conflictCode?: string;
  conflictMessage?: string;
  attempts: number;
  createdAt: number;
  updatedAt: number;
};

export type LocalDiscardedOutbox = LocalOutbox & { discardedAt: number };

export type LocalSyncMeta = {
  key: string;
  tenantId: string;
  storeId: string;
  lastSyncedAt: number | null;
  lastSyncCursor: string | null;
  updatedAt: number;
};

// id is the unique composite identifier.
// key is the actual setting name.
export type LocalSetting = {
  id: string;
  key: string;
  tenantId: string;
  storeId: string | null;
  value: unknown;
  updatedAt: number;
};

export type LocalCustomer = {
  id: string;
  tenantId: string;
  storeId: string;
  name: string;
  phone: string | null;
  email: string | null;
  updatedAt: number;
  syncedAt: number | null;
};

class PosLocalDatabase extends Dexie {
  products!: EntityTable<LocalProduct, "id">;
  sales!: EntityTable<LocalSale, "id">;
  outbox!: EntityTable<LocalOutbox, "id">;
  discardedOutbox!: EntityTable<LocalDiscardedOutbox, "id">;
  syncMeta!: EntityTable<LocalSyncMeta, "key">;
  settings!: EntityTable<LocalSetting, "id">;
  customers!: EntityTable<LocalCustomer, "id">;

  constructor() {
    super("pos-local-database");

    // Version 1: Original database schema.
    this.version(1).stores({
      products:
        "id, tenantId, storeId, name, sku, barcode, isActive, updatedAt",

      sales:
        "id, tenantId, storeId, invoiceNumber, status, createdAt, syncedAt",

      outbox:
        "id, tenantId, storeId, operation, entityType, entityId, status, createdAt",

      syncMeta:
        "key, tenantId, storeId, updatedAt",

      settings:
        "key, tenantId, storeId, updatedAt",

      customers:
        "id, tenantId, storeId, name, phone, email, updatedAt",
    });

    // Version 2: Give settings a separate composite primary key.
    this.version(2)
      .stores({
        products:
          "id, tenantId, storeId, name, sku, barcode, isActive, updatedAt",

        sales:
          "id, tenantId, storeId, invoiceNumber, status, createdAt, syncedAt",

        outbox:
          "id, tenantId, storeId, operation, entityType, entityId, status, createdAt",

        syncMeta:
          "key, tenantId, storeId, updatedAt",

        settings:
          "id, key, tenantId, storeId, updatedAt",

        customers:
          "id, tenantId, storeId, name, phone, email, updatedAt",
      })
      .upgrade(async (transaction) => {
        const settingsTable = transaction.table("settings");

        await settingsTable.toCollection().modify((setting: LocalSetting) => {
          setting.id = `${setting.tenantId}:${setting.storeId ?? "tenant"}:${setting.key}`;
        });
      });

    // Version 3: Preserve manager-discarded conflicts in a separate archive.
    this.version(3).stores({
      products: "id, tenantId, storeId, name, sku, barcode, isActive, updatedAt",
      sales: "id, tenantId, storeId, invoiceNumber, status, createdAt, syncedAt",
      outbox: "id, tenantId, storeId, operation, entityType, entityId, status, createdAt",
      discardedOutbox: "id, tenantId, storeId, entityType, entityId, discardedAt",
      syncMeta: "key, tenantId, storeId, updatedAt",
      settings: "id, key, tenantId, storeId, updatedAt",
      customers: "id, tenantId, storeId, name, phone, email, updatedAt",
    });
  }
}

export const localDb = new PosLocalDatabase();

/**
 * Clear all local database tables.
 */
export async function clearLocalDatabase(): Promise<void> {
  await localDb.transaction(
    "rw",
    [
      localDb.products,
      localDb.sales,
      localDb.outbox,
      localDb.discardedOutbox,
      localDb.syncMeta,
      localDb.settings,
      localDb.customers,
    ],
    async () => {
      await Promise.all([
        localDb.products.clear(),
        localDb.sales.clear(),
        localDb.outbox.clear(),
        localDb.discardedOutbox.clear(),
        localDb.syncMeta.clear(),
        localDb.settings.clear(),
        localDb.customers.clear(),
      ]);
    },
  );
}

/**
 * Close the local database connection.
 */
export async function closeLocalDatabase(): Promise<void> {
  localDb.close();
}
