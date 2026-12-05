import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { removeProductBarcode } from "@/src/server/services/product.service";

type Context = { params: Promise<{ productId: string; barcodeId: string }> };

export const DELETE = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { productId, barcodeId } = await params;

    await removeProductBarcode(productId, barcodeId, user.organizationId);

    return NextResponse.json(
      { success: true, message: "Barcode removed successfully" },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};