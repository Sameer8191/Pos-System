import { NextRequest, NextResponse } from "next/server";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createPurchase, listPurchases } from "@/src/server/services/inventory/purchase.service";
import { createPurchaseSchema, purchaseQuerySchema } from "@/src/server/validators/inventory/purchase.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const GET = async (request: NextRequest) => {
  try {
    const query = purchaseQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ success: false, message: "Invalid query", errors: query.error.flatten() }, { status: 400 });
    const user = query.data.storeId
      ? await requireStorePermission(query.data.storeId, "inventory:manage")
      : await requirePermission("inventory:manage");
    const data = await listPurchases(user.organizationId, query.data);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const parsed = await parseJsonBody(request, createPurchaseSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "inventory:manage");
    const data = await createPurchase(parsed.data, user.organizationId, user.userId);
    return NextResponse.json({ success: true, message: "Purchase created", data }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
