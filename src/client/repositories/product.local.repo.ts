
import { localDb, type LocalProduct } from "../db/local-db";

// ============================================
// Types
// ============================================

export type SaveLocalProductInput = LocalProduct;

export type GetLocalProductsOptions = {
  includeInactive?: boolean;
  limit?: number;
};

// ============================================
// Save / Update product
// ============================================

export async function saveLocalProduct(
  product: SaveLocalProductInput,
): Promise<void> {
  await localDb.products.put(product);
}

// ============================================
// Bulk cache products
// ============================================

export async function saveLocalProducts(
  products: SaveLocalProductInput[],
  tenantId: string,
  storeId: string,
): Promise<void> {
  if (products.some((product) => product.tenantId !== tenantId || product.storeId !== storeId)) {
    throw new Error("A product catalog refresh must contain one tenant and store");
  }
  await localDb.transaction("rw", localDb.products, async () => {
    const existing = await localDb.products.where("tenantId").equals(tenantId)
      .filter((product) => product.storeId === storeId).toArray();
    const returnedIds = new Set(products.map((product) => product.id));
    await localDb.products.bulkDelete(existing.filter((product) => !returnedIds.has(product.id)).map((product) => product.id));
    await localDb.products.bulkPut(products);
  });
}

// ============================================
// Find product by ID
// ============================================

export async function findLocalProductById(
  tenantId: string,
  storeId: string,
  productId: string,
): Promise<LocalProduct | undefined> {
  return localDb.products
    .where("id")
    .equals(productId)
    .filter(
      (product) =>
        product.tenantId === tenantId &&
        product.storeId === storeId,
    )
    .first();
}

// ============================================
// Find product by barcode
// ============================================

export async function findLocalProductByBarcode(
  tenantId: string,
  storeId: string,
  barcode: string,
): Promise<LocalProduct | undefined> {
  return localDb.products
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (product) =>
        product.storeId === storeId &&
        product.barcode === barcode &&
        product.isActive,
    )
    .first();
}

// ============================================
// Find product by SKU
// ============================================

export async function findLocalProductBySku(
  tenantId: string,
  storeId: string,
  sku: string,
): Promise<LocalProduct | undefined> {
  return localDb.products
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (product) =>
        product.storeId === storeId &&
        product.sku === sku &&
        product.isActive,
    )
    .first();
}

// ============================================
// Get all products for a store
// ============================================

export async function findLocalProductsByStore(
  tenantId: string,
  storeId: string,
  options: GetLocalProductsOptions = {},
): Promise<LocalProduct[]> {
  const {
    includeInactive = false,
    limit,
  } = options;

  let query = localDb.products
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (product) =>
        product.storeId === storeId &&
        (includeInactive || product.isActive),
    );

  if (limit !== undefined) {
    query = query.limit(limit);
  }

  return query.toArray();
}

// ============================================
// Search products
// ============================================

export async function searchLocalProducts(
  tenantId: string,
  storeId: string,
  searchTerm: string,
  limit = 50,
): Promise<LocalProduct[]> {
  const term = searchTerm.trim().toLowerCase();

  if (!term || limit <= 0) {
    return [];
  }

  return localDb.products
    .where("tenantId")
    .equals(tenantId)
    .filter((product) => {
      if (
        product.storeId !== storeId ||
        !product.isActive
      ) {
        return false;
      }

      return (
        product.name.toLowerCase().includes(term) ||
        product.sku?.toLowerCase().includes(term) === true ||
        product.barcode?.toLowerCase().includes(term) === true
      );
    })
    .limit(limit)
    .toArray();
}

// ============================================
// Delete product
// ============================================

export async function deleteLocalProduct(
  tenantId: string,
  storeId: string,
  productId: string,
): Promise<void> {
  await localDb.products
    .where("id")
    .equals(productId)
    .filter(
      (product) =>
        product.tenantId === tenantId &&
        product.storeId === storeId,
    )
    .delete();
}

// ============================================
// Clear products for a store
// ============================================

export async function clearLocalProductsByStore(
  tenantId: string,
  storeId: string,
): Promise<void> {
  await localDb.products
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (product) => product.storeId === storeId,
    )
    .delete();
}
