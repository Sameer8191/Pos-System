import { NextRequest, NextResponse } from "next/server";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  deleteProduct,
  getProduct,
  updateProduct,
} from "@/src/server/services/catalog/product.service";
import { updateProductSchema } from "@/src/server/validators/catalog/product.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ productId: string }> };

export const GET = async (_request: NextRequest, { params }: Context) => {
  try {
    const storeId = _request.nextUrl.searchParams.get("storeId") ?? undefined;
    const user = storeId
      ? await requireStorePermission(storeId, "products:read")
      : await requirePermission("products:read");
    const { productId } = await params;
    const parsedId = parseCuid2Param(productId, "product ID");
    if (!parsedId.ok) return parsedId.response;

    const product = await getProduct(parsedId.data, user.organizationId, storeId);
    const canViewPurchasePrice = user.tenantRole === "OWNER" || user.tenantRole === "ADMIN";
    const responseProduct = canViewPurchasePrice
      ? product
      : Object.fromEntries(Object.entries(product).filter(([key]) => key !== "purchasePrice"));
    return NextResponse.json({ success: true, data: responseProduct }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const PATCH = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { productId } = await params;
    const parsedId = parseCuid2Param(productId, "product ID");
    if (!parsedId.ok) return parsedId.response;

    const parsed = await parseJsonBody(request, updateProductSchema);
    if (!parsed.ok) return parsed.response;

    const product = await updateProduct(
      parsedId.data,
      user.organizationId,
      parsed.data,
    );

    return NextResponse.json(
      { success: true, message: "Product updated successfully", data: product },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};

export const DELETE = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { productId } = await params;
    const parsedId = parseCuid2Param(productId, "product ID");
    if (!parsedId.ok) return parsedId.response;

    await deleteProduct(parsedId.data, user.organizationId);

    return NextResponse.json(
      { success: true, message: "Product deleted successfully" },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
