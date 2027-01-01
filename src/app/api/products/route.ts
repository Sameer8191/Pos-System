import { NextRequest, NextResponse } from "next/server";
import { requireAnyStorePermission, requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  createProduct,
  getProductsByTenantId,
} from "@/src/server/services/catalog/product.service";
import {
  createProductSchema,
  productListQuerySchema,
} from "@/src/server/validators/catalog/product.schema";
import { parseJsonBody } from "@/src/server/utils/request";
import { signOfflinePriceSnapshot } from "@/src/server/services/sales/offline-price-snapshot";
import { db } from "@/src/server/prisma/db";
import { findBarcodesByProductIds } from "@/src/server/repositories/catalog/product-barcode.repo";

export const GET = async (request: NextRequest) => {
  try {
    const query = productListQuerySchema.safeParse(
      Object.fromEntries(request.nextUrl.searchParams),
    );

    if (!query.success) {
      return NextResponse.json(
        { success: false, message: "Invalid query", errors: query.error.flatten() },
        { status: 400 },
      );
    }

    const user = query.data.storeId
      ? await requireStorePermission(query.data.storeId, "products:read")
      : await requireAnyStorePermission("products:read");

    const data = await getProductsByTenantId(user.organizationId, query.data);
    let responseData = data;
    if (query.data.storeId) {
      const productIds = data.items.map((item) => item.id);
      const taxRateIds = [...new Set(data.items.map((item) => item.taxRateId))];
      const [taxRates, barcodes] = await Promise.all([
        taxRateIds.length
          ? db.orm.public.TaxRate.where({ tenantId: user.organizationId }).where((rate) => rate.id.in(taxRateIds)).all()
          : Promise.resolve([]),
        findBarcodesByProductIds(productIds, user.organizationId),
      ]);
      const taxRateMap = new Map(taxRates.map((rate) => [rate.id, rate.rateBps]));
      const barcodesByProductId = new Map<string, { id: string; code: string; isPrimary: boolean }[]>();
      for (const barcode of barcodes) {
        const productBarcodes = barcodesByProductId.get(barcode.productId) ?? [];
        productBarcodes.push({ id: barcode.id, code: barcode.code, isPrimary: barcode.isPrimary });
        barcodesByProductId.set(barcode.productId, productBarcodes);
      }
      responseData = {
        ...data,
        items: data.items.map((item) => {
          const taxRateBps = taxRateMap.get(item.taxRateId);
          return {
            ...item,
            taxRate: taxRateBps === undefined ? null : { rateBps: taxRateBps },
            barcodes: barcodesByProductId.get(item.id) ?? [],
            offlinePriceProof: taxRateBps === undefined ? null : signOfflinePriceSnapshot({
              tenantId: user.organizationId,
              storeId: query.data.storeId!,
              productId: item.id,
              unitPrice: item.sellingPrice,
              taxRateBps,
              taxInclusive: item.taxInclusive,
            }),
          };
        }),
      };
    }

    const canViewPurchasePrice = user.tenantRole === "OWNER" || user.tenantRole === "ADMIN";
    const outputData = canViewPurchasePrice ? responseData : {
        ...responseData,
        items: responseData.items.map((item) => Object.fromEntries(
          Object.entries(item).filter(([key]) => key !== "purchasePrice"),
        )),
      };
    return NextResponse.json({ success: true, data: outputData }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");

    const parsed = await parseJsonBody(request, createProductSchema);
    if (!parsed.ok) return parsed.response;

    const product = await createProduct(parsed.data, user.organizationId);

    return NextResponse.json(
      { success: true, message: "Product created successfully", data: product },
      { status: 201 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
