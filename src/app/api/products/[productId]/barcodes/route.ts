import { NextRequest, NextResponse } from "next/server";
import { requireAnyStorePermission, requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  addProductBarcode,
  getProductBarcodes,
} from "@/src/server/services/catalog/product.service";
import { addBarcodeSchema } from "@/src/server/validators/catalog/product.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ productId: string }> };

export const GET = async (_request: NextRequest, { params }: Context) => {
  try {
    const user = await requireAnyStorePermission("products:read");
    const { productId } = await params;
    const parsedId = parseCuid2Param(productId, "product ID");
    if (!parsedId.ok) return parsedId.response;

    const barcodes = await getProductBarcodes(parsedId.data, user.organizationId);

    return NextResponse.json({ success: true, data: barcodes }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const POST = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { productId } = await params;
    const parsedId = parseCuid2Param(productId, "product ID");
    if (!parsedId.ok) return parsedId.response;

    const parsed = await parseJsonBody(request, addBarcodeSchema);
    if (!parsed.ok) return parsed.response;

    const barcode = await addProductBarcode(
      parsedId.data,
      parsed.data,
      user.organizationId,
    );

    return NextResponse.json(
      { success: true, message: "Barcode added successfully", data: barcode },
      { status: 201 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
