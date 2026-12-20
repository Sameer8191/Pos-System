
import { localDb, type LocalSale } from "../db/local-db";

// ============================================
// Types
// ============================================

export type SaveLocalSaleInput = LocalSale;

export type GetLocalSalesOptions = {
  status?: LocalSale["status"];
  limit?: number;
};

// ============================================
// Save / Update sale
// ============================================

export async function saveLocalSale(
  sale: SaveLocalSaleInput,
): Promise<void> {
  await localDb.sales.put(sale);
}

// ============================================
// Bulk save sales
// ============================================

export async function saveLocalSales(
  sales: SaveLocalSaleInput[],
): Promise<void> {
  if (sales.length === 0) return;

  await localDb.sales.bulkPut(sales);
}

// ============================================
// Find sale by ID
// ============================================

export async function findLocalSaleById(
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
// Find sale by invoice number
// ============================================

export async function findLocalSaleByInvoiceNumber(
  tenantId: string,
  storeId: string,
  invoiceNumber: string,
): Promise<LocalSale | undefined> {
  return localDb.sales
    .where("invoiceNumber")
    .equals(invoiceNumber)
    .filter(
      (sale) =>
        sale.tenantId === tenantId &&
        sale.storeId === storeId,
    )
    .first();
}

// ============================================
// Get all sales for a store
// ============================================

export async function findLocalSalesByStore(
  tenantId: string,
  storeId: string,
  options: GetLocalSalesOptions = {},
): Promise<LocalSale[]> {
  const { status, limit } = options;

  let query = localDb.sales
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (sale) =>
        sale.storeId === storeId &&
        (status === undefined || sale.status === status),
    )
    .reverse();

  if (limit !== undefined) {
    query = query.limit(limit);
  }

  return query.toArray();
}

// ============================================
// Get pending offline sales
// ============================================

export async function findPendingLocalSales(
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
// Update sale status
// ============================================

export async function updateLocalSaleStatus(
  tenantId: string,
  storeId: string,
  saleId: string,
  status: LocalSale["status"],
): Promise<number> {
  return localDb.sales
    .where("id")
    .equals(saleId)
    .filter(
      (sale) =>
        sale.tenantId === tenantId &&
        sale.storeId === storeId,
    )
    .modify({ status });
}

// ============================================
// Mark sale as synchronized
// ============================================

export async function markLocalSaleAsSynced(
  tenantId: string,
  storeId: string,
  saleId: string,
): Promise<number> {
  return localDb.sales
    .where("id")
    .equals(saleId)
    .filter(
      (sale) =>
        sale.tenantId === tenantId &&
        sale.storeId === storeId,
    )
    .modify({
      syncedAt: Date.now(),
    });
}

// ============================================
// Delete local sale
// ============================================

export async function deleteLocalSale(
  tenantId: string,
  storeId: string,
  saleId: string,
): Promise<void> {
  await localDb.sales
    .where("id")
    .equals(saleId)
    .filter(
      (sale) =>
        sale.tenantId === tenantId &&
        sale.storeId === storeId,
    )
    .delete();
}

// ============================================
// Clear local sales for a store
// ============================================

export async function clearLocalSalesByStore(
  tenantId: string,
  storeId: string,
): Promise<void> {
  await localDb.sales
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (sale) => sale.storeId === storeId,
    )
    .delete();
}
