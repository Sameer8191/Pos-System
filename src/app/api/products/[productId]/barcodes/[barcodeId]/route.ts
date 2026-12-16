import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { removeProductBarcode } from "@/src/server/services/catalog/product.service";
import { parseCuid2Param } from "@/src/server/utils/request";

type Context = { params: Promise<{ productId: string; barcodeId: string }> };

export const DELETE = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { productId, barcodeId } = await params;
    const parsedProductId = parseCuid2Param(productId, "product ID");
    if (!parsedProductId.ok) return parsedProductId.response;
    const parsedBarcodeId = parseCuid2Param(barcodeId, "barcode ID");
    if (!parsedBarcodeId.ok) return parsedBarcodeId.response;

    await removeProductBarcode(
      parsedProductId.data,
      parsedBarcodeId.data,
      user.organizationId,
    );

    return NextResponse.json(
      { success: true, message: "Barcode removed successfully" },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};