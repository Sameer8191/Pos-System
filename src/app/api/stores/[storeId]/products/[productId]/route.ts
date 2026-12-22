import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { updateStoreProductOverride } from "@/src/server/services/catalog/product.service";
import { storeProductOverrideSchema } from "@/src/server/validators/catalog/store-product.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ storeId: string; productId: string }> };

export const PATCH = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const { storeId, productId } = await params;
    const validStore = parseCuid2Param(storeId, "store ID");
    if (!validStore.ok) return validStore.response;
    const validProduct = parseCuid2Param(productId, "product ID");
    if (!validProduct.ok) return validProduct.response;
    const user = await requireStorePermission(validStore.data, "products:manage");
    const parsed = await parseJsonBody(request, storeProductOverrideSchema);
    if (!parsed.ok) return parsed.response;
    const data = await updateStoreProductOverride(validStore.data, validProduct.data, user.organizationId, parsed.data);
    return NextResponse.json({ success: true, message: "Store product updated", data });
  } catch (error) { return errorHandler(error); }
};
