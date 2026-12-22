import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import AppError from "@/src/server/utils/error";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { getProductByBarcode } from "@/src/server/services/catalog/product.service";

type Context = { params: Promise<{ barcode: string }> };

export const GET = async (_request: NextRequest, { params }: Context) => {
  try {
    const storeId = _request.nextUrl.searchParams.get("storeId");
    if (!storeId) throw new AppError("storeId is required", 400);
    const user = await requireStorePermission(storeId, "products:read");
    const { barcode } = await params;

    const product = await getProductByBarcode(barcode, user.organizationId, storeId);

    return NextResponse.json({ success: true, data: product }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};
