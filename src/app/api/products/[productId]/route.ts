import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  deleteProduct,
  getProduct,
  updateProduct,
} from "@/src/server/services/product.service";
import { updateProductSchema } from "@/src/server/validators/product.schema";
import { parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ productId: string }> };

export const GET = async (_request: NextRequest, { params }: Context) => {
  try {
    const user = await requirePermission("products:manage");
    const { productId } = await params;

    const product = await getProduct(productId, user.organizationId);

    return NextResponse.json({ success: true, data: product }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const PATCH = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { productId } = await params;

    const parsed = await parseJsonBody(request, updateProductSchema);
    if (!parsed.ok) return parsed.response;

    const product = await updateProduct(
      productId,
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

    await deleteProduct(productId, user.organizationId);

    return NextResponse.json(
      { success: true, message: "Product deleted successfully" },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};