import "server-only";

import { db } from "../../prisma/db";

import {
  findProductById,
  findProductsByTenantId,
  findProductBySku,
  findProductsBySkus,
  createProduct as createProductRecord,
  updateProduct as updateProductRecord,
  deleteProduct as deleteProductRecord,
} from "../../repositories/catalog/product.repo";

import {
  createBarcode,
  findBarcodeByCode,
  findBarcodesByCodes,
  findBarcodeByIdForProduct,
  findBarcodesByProductId,
  clearPrimaryBarcodes,
  setPrimaryBarcode,
  deleteBarcodesByProductId,
  deleteBarcode,
} from "../../repositories/catalog/product-barcode.repo";

import {
  findCategoryById,
  findCategoriesByIds,
} from "../../repositories/catalog/category.repo";
import { findUnitById, findUnitsByIds } from "../../repositories/catalog/unit.repo";
import {
  findTaxRateById,
  findTaxRatesByIds,
} from "../../repositories/catalog/tax-rate.repo";

import type {
  CreateProductInput,
  UpdateProductInput,
} from "../../validators/catalog/product.schema";
import type { ProductImportInput } from "../../validators/catalog/product-import.schema";

import AppError from "../../utils/error";
import { ImportValidationError } from "../../utils/import-error";
import type { ImportRowError } from "../../utils/import-error";
import { mapPrismaError, withDbErrors } from "../../utils/prisma-error";
import { logger } from "../../utils/logger";
import { withDbRetry } from "../../utils/db-retry";
import { findStoreProducts, findUnavailableStoreProductIds, saveStoreProduct } from "../../repositories/catalog/store-product.repo";
import type { StoreProductOverrideInput } from "../../validators/catalog/store-product.schema";
import { findActiveStoreByIdForTenant } from "../../repositories/core/store.repo";

/* -------------------------------------------------------------------------- */
/*  Types and constants                                                       */
/* -------------------------------------------------------------------------- */

export type ProductListQuery = {
  page?: number;
  limit?: number;
  search?: string;
  storeId?: string;
};

const IMPORT_CHUNK_SIZE = 500;

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

const unique = <T>(list: T[]) => [...new Set(list)];

// If a product has barcodes but none is primary, the first one becomes primary.
const withDefaultPrimary = <T extends { isPrimary?: boolean }>(list: T[]) =>
  list.length > 0 && !list.some((b) => b.isPrimary)
    ? list.map((b, i) => (i === 0 ? { ...b, isPrimary: true } : b))
    : list;

// Reference IDs come from the request body, so a bad one is a 400, not a 404.
const validateCategory = async (
  categoryId: string | null | undefined,
  tenantId: string,
) => {
  if (!categoryId) return;

  // findCategoryById excludes soft-deleted categories.
  const category = await findCategoryById(categoryId, tenantId);
  if (!category) throw new AppError("Category not found", 400);
};

const validateUnit = async (unitId: string, tenantId: string) => {
  const unit = await findUnitById(unitId, tenantId);
  if (!unit) throw new AppError("Unit not found", 400);
};

const validateTaxRate = async (taxRateId: string, tenantId: string) => {
  const taxRate = await findTaxRateById(taxRateId, tenantId);
  if (!taxRate) throw new AppError("Tax rate not found", 400);
  if (!taxRate.isActive) throw new AppError("Tax rate is inactive", 400);
};

// Throws 409 if any of these codes already exists in the tenant.
const assertBarcodesFree = async (codes: string[], tenantId: string) => {
  if (codes.length === 0) return;

  const existing = await findBarcodesByCodes(codes, tenantId);
  if (existing.length > 0) {
    const taken = existing.map((b) => b.code).join(", ");
    throw new AppError(`Barcode already exists: ${taken}`, 409);
  }
};

/* -------------------------------------------------------------------------- */
/*  Reads                                                                     */
/* -------------------------------------------------------------------------- */

// Paginated list. The repo filters deletedAt = null and, when `search` is
// given, matches name, SKU and barcode. It returns { items, total }.
export const getProductsByTenantId = async (
  tenantId: string,
  query: ProductListQuery = {},
) => {
  const page = Math.max(1, Math.floor(query.page ?? 1));
  const limit = Math.min(100, Math.max(1, Math.floor(query.limit ?? 20)));
  const search = query.search?.trim() || undefined;
  if (query.storeId && !(await findActiveStoreByIdForTenant(query.storeId, tenantId))) {
    throw new AppError("Store not found", 404);
  }

  const { items, total } = await findProductsByTenantId(tenantId, {
    skip: (page - 1) * limit,
    take: limit,
    search,
  });

  const overrides = query.storeId
    ? await findStoreProducts(tenantId, query.storeId, items.map((product) => product.id))
    : [];
  const overrideMap = new Map(overrides.map((row) => [row.productId, row]));
  const visible = query.storeId
    ? items.filter((product) => overrideMap.get(product.id)?.isAvailable !== false)
    : items;
  const unavailableIds = query.storeId
    ? await findUnavailableStoreProductIds(tenantId, query.storeId)
    : [];
  return {
    items: visible.map((product) => ({
      ...product,
      sellingPrice: overrideMap.get(product.id)?.sellingPriceOverride ?? product.sellingPrice,
      storeProduct: overrideMap.get(product.id) ?? null,
    })),
    total: query.storeId ? Math.max(0, total - unavailableIds.length) : total,
    page,
    limit,
  };
};

export const getProduct = async (id: string, tenantId: string, storeId?: string) => {
  const product = await findProductById(id, tenantId);
  if (!product) throw new AppError("Product not found", 404);
  if (!storeId) return product;
  if (!(await findActiveStoreByIdForTenant(storeId, tenantId))) throw new AppError("Store not found", 404);
  const [override] = await findStoreProducts(tenantId, storeId, [id]);
  if (override?.isAvailable === false) throw new AppError("Product is unavailable at this store", 404);
  return { ...product, sellingPrice: override?.sellingPriceOverride ?? product.sellingPrice, storeProduct: override ?? null };
};

export const getProductBySku = async (sku: string, tenantId: string) => {
  const product = await findProductBySku(sku, tenantId);
  if (!product) throw new AppError("Product not found", 404);
  return product;
};

export const getProductByBarcode = async (code: string, tenantId: string, storeId?: string) => {
  const barcode = await findBarcodeByCode(code, tenantId);
  if (!barcode) throw new AppError("Product not found", 404);
  return getProduct(barcode.productId, tenantId, storeId);
};

export const updateStoreProductOverride = async (
  storeId: string,
  productId: string,
  tenantId: string,
  data: StoreProductOverrideInput,
) => {
  if (!(await findActiveStoreByIdForTenant(storeId, tenantId))) throw new AppError("Store not found", 404);
  const product = await findProductById(productId, tenantId);
  if (!product) throw new AppError("Product not found", 404);
  const price = data.sellingPriceOverride;
  if (price !== undefined && price !== null && price > product.mrp) {
    throw new AppError("Store selling price cannot exceed product MRP", 400);
  }
  return withDbRetry(() => db.transaction((tx) => saveStoreProduct(tenantId, storeId, productId, data, tx)));
};

export const getProductBarcodes = async (
  productId: string,
  tenantId: string,
) => {
  await getProduct(productId, tenantId);
  return findBarcodesByProductId(productId, tenantId);
};

/* -------------------------------------------------------------------------- */
/*  Create                                                                    */
/* -------------------------------------------------------------------------- */

export const createProduct = async (
  data: CreateProductInput,
  tenantId: string,
) => {
  if (await findProductBySku(data.sku, tenantId)) {
    throw new AppError("Product SKU already exists", 409);
  }

  await validateCategory(data.categoryId, tenantId);
  await validateUnit(data.unitId, tenantId);
  await validateTaxRate(data.taxRateId, tenantId);

  const { barcodes = [], ...productData } = data;
  const barcodeList = withDefaultPrimary(barcodes);

  await assertBarcodesFree(
    barcodeList.map((b) => b.code),
    tenantId,
  );

  // The pre-checks give friendly errors; the unique constraints are the real
  // guard against two requests racing, so DB errors are mapped too.
  return withDbErrors(() =>
    withDbRetry(() => db.transaction(async (tx) => {
      const product = await createProductRecord(productData, tenantId, tx);

      for (const barcode of barcodeList) {
        await createBarcode(
          {
            code: barcode.code,
            isPrimary: barcode.isPrimary,
            productId: product.id,
          },
          tenantId,
          tx,
        );
      }

      return product;
    })),
  );
};

/* -------------------------------------------------------------------------- */
/*  Bulk import                                                               */
/* -------------------------------------------------------------------------- */

export const importProducts = async (
  data: ProductImportInput,
  tenantId: string,
) => {
  const rows = data.products;
  const errors: ImportRowError[] = [];
  const addError = (index: number, field: string, message: string) =>
    errors.push({ row: index + 1, field, message });

  // 1. Load everything once instead of querying per row.
  const skus = rows.map((p) => p.sku);
  const codes = rows.flatMap((p) => (p.barcodes ?? []).map((b) => b.code));
  const categoryIds = unique(
    rows.map((p) => p.categoryId).filter((id): id is string => !!id),
  );
  const unitIds = unique(rows.map((p) => p.unitId));
  const taxRateIds = unique(rows.map((p) => p.taxRateId));

  const [existingSkus, existingCodes, categories, units, taxRates] =
    await Promise.all([
      findProductsBySkus(skus, tenantId),
      findBarcodesByCodes(codes, tenantId),
      findCategoriesByIds(categoryIds, tenantId),
      findUnitsByIds(unitIds, tenantId),
      findTaxRatesByIds(taxRateIds, tenantId),
    ]);

  const skuSet = new Set(existingSkus.map((p) => p.sku));
  const codeSet = new Set(existingCodes.map((b) => b.code));
  const categorySet = new Set(categories.map((c) => c.id));
  const unitSet = new Set(units.map((u) => u.id));
  const taxRateMap = new Map(taxRates.map((t) => [t.id, t]));

  // 2. Validate every row in memory and collect all problems.
  const seenSkus = new Set<string>();
  const seenCodes = new Set<string>();

  rows.forEach((row, i) => {
    if (seenSkus.has(row.sku)) {
      addError(i, "sku", `Duplicate SKU in file: ${row.sku}`);
    } else if (skuSet.has(row.sku)) {
      addError(i, "sku", `SKU already exists: ${row.sku}`);
    }
    seenSkus.add(row.sku);

    if (row.categoryId && !categorySet.has(row.categoryId)) {
      addError(i, "categoryId", "Category not found");
    }
    if (!unitSet.has(row.unitId)) {
      addError(i, "unitId", "Unit not found");
    }

    const taxRate = taxRateMap.get(row.taxRateId);
    if (!taxRate) addError(i, "taxRateId", "Tax rate not found");
    else if (!taxRate.isActive)
      addError(i, "taxRateId", "Tax rate is inactive");

    if (row.sellingPrice > row.mrp) {
      addError(i, "sellingPrice", "Selling price cannot exceed MRP");
    }

    for (const barcode of row.barcodes ?? []) {
      if (seenCodes.has(barcode.code)) {
        addError(i, "barcodes", `Duplicate barcode in file: ${barcode.code}`);
      } else if (codeSet.has(barcode.code)) {
        addError(i, "barcodes", `Barcode already exists: ${barcode.code}`);
      }
      seenCodes.add(barcode.code);
    }
  });

  if (errors.length > 0) throw new ImportValidationError(errors);

  // 3. Insert in chunks so one huge transaction doesn't time out. The import is
  //    no longer all-or-nothing, so a failure reports how much was saved.
  const created = [];

  for (let start = 0; start < rows.length; start += IMPORT_CHUNK_SIZE) {
    const chunk = rows.slice(start, start + IMPORT_CHUNK_SIZE);

    try {
      const saved = await withDbRetry(() => db.transaction(async (tx) => {
        const result = [];

        for (const item of chunk) {
          const { barcodes = [], ...productData } = item;
          const product = await createProductRecord(productData, tenantId, tx);

          for (const barcode of withDefaultPrimary(barcodes)) {
            await createBarcode(
              {
                code: barcode.code,
                isPrimary: barcode.isPrimary,
                productId: product.id,
              },
              tenantId,
              tx,
            );
          }

          result.push(product);
        }

        return result;
      }));

      created.push(...saved);
    } catch (error) {
      const mapped = mapPrismaError(error);

      // Only expose messages from known errors. Anything else may contain
      // table or constraint names, so it is logged and replaced.
      const isKnown = mapped instanceof AppError;
      const status = isKnown ? mapped.statusCode : 500;
      const reason = isKnown ? mapped.message : "Unexpected database error";

      if (!isKnown) logger.error({ err: error }, "Product import chunk failed");

      throw new AppError(
        `Import stopped at rows ${start + 1}-${start + chunk.length}: ${reason}. ` +
          `${created.length} of ${rows.length} rows were saved before the failure.`,
        status,
      );
    }
  }

  return created;
};

/* -------------------------------------------------------------------------- */
/*  Barcodes                                                                  */
/* -------------------------------------------------------------------------- */

export const addProductBarcode = async (
  productId: string,
  data: { code: string; isPrimary?: boolean },
  tenantId: string,
) => {
  await getProduct(productId, tenantId);
  await assertBarcodesFree([data.code], tenantId);

  return withDbErrors(() =>
    withDbRetry(() => db.transaction(async (tx) => {
      // The first barcode on a product is always primary.
      const existing = await findBarcodesByProductId(productId, tenantId, tx);
      const isPrimary = data.isPrimary === true || existing.length === 0;

      if (isPrimary) await clearPrimaryBarcodes(productId, tenantId, tx);

      return createBarcode(
        { code: data.code, isPrimary, productId },
        tenantId,
        tx,
      );
    })),
  );
};

export const removeProductBarcode = async (
  productId: string,
  barcodeId: string,
  tenantId: string,
) => {
  const barcode = await findBarcodeByIdForProduct(
    barcodeId,
    productId,
    tenantId,
  );
  if (!barcode) throw new AppError("Barcode not found", 404);

  return withDbRetry(() => db.transaction(async (tx) => {
    const removed = await deleteBarcode(barcodeId, tenantId, tx);

    // If the primary was removed, promote the oldest remaining barcode.
    if (barcode.isPrimary) {
      const remaining = await findBarcodesByProductId(productId, tenantId, tx);
      if (remaining.length > 0) {
        await setPrimaryBarcode(remaining[0].id, tenantId, tx);
      }
    }

    return removed;
  }));
};

/* -------------------------------------------------------------------------- */
/*  Update                                                                    */
/* -------------------------------------------------------------------------- */

// Barcodes are managed through their own endpoints, not here.
export const updateProduct = async (
  id: string,
  tenantId: string,
  data: UpdateProductInput,
) => {
  const product = await findProductById(id, tenantId);
  if (!product) throw new AppError("Product not found", 404);

  if (
    data.sku &&
    data.sku !== product.sku &&
    (await findProductBySku(data.sku, tenantId))
  ) {
    throw new AppError("Product SKU already exists", 409);
  }

  if (data.categoryId !== undefined) {
    await validateCategory(data.categoryId, tenantId);
  }
  if (data.unitId !== undefined) await validateUnit(data.unitId, tenantId);
  if (data.taxRateId !== undefined) {
    await validateTaxRate(data.taxRateId, tenantId);
  }

  // Compare against the merged values, since the client may send only one.
  const finalMrp = data.mrp ?? product.mrp;
  const finalSellingPrice = data.sellingPrice ?? product.sellingPrice;

  if (finalSellingPrice > finalMrp) {
    throw new AppError("Selling price cannot exceed MRP", 400);
  }
  if (data.mrp !== undefined) {
    const overrides = await db.orm.public.StoreProduct.where({ tenantId, productId: id }).all();
    if (overrides.some((row) => row.sellingPriceOverride !== null && row.sellingPriceOverride > finalMrp)) {
      throw new AppError("MRP cannot be lower than an existing store selling price", 409);
    }
  }

  return withDbErrors(() => updateProductRecord(id, tenantId, data));
};

/* -------------------------------------------------------------------------- */
/*  Soft delete                                                               */
/* -------------------------------------------------------------------------- */

// Soft delete, and free the product's SKU and barcodes so they can be reused.
// Old sales must snapshot name/SKU at sale time and not rely on this row.
export const deleteProduct = async (id: string, tenantId: string) => {
  const product = await findProductById(id, tenantId);
  if (!product) throw new AppError("Product not found", 404);

  return withDbRetry(() => db.transaction(async (tx) => {
    await deleteBarcodesByProductId(id, tenantId, tx);

    // Rename the SKU so @@unique([tenantId, sku]) no longer blocks reuse.
    await updateProductRecord(
      id,
      tenantId,
      { sku: `${product.sku}~del~${id.slice(-6)}` },
      tx,
    );

    return deleteProductRecord(id, tenantId, tx);
  }));
};
