import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { cancelPurchase, getPurchase, updatePurchase } from "@/src/server/services/inventory/purchase.service";
import { purchaseIdSchema, updatePurchaseSchema } from "@/src/server/validators/inventory/purchase.schema";
import { parseJsonBody } from "@/src/server/utils/request";
import { z } from "zod";

const paramsSchema = purchaseIdSchema.extend({ storeId: z.cuid2("Invalid store ID") });
type Context = { params: Promise<{ id: string }> };

export const GET = async (request: NextRequest, { params }: Context) => {
  try {
    const { id } = await params;
    const parsed = paramsSchema.safeParse({ id, storeId: request.nextUrl.searchParams.get("storeId") });
    if (!parsed.success) return NextResponse.json({ success: false, message: "Invalid purchase or store ID", errors: parsed.error.flatten() }, { status: 400 });
    const user = await requireStorePermission(parsed.data.storeId, "inventory:manage");
    const data = await getPurchase(id, user.organizationId, parsed.data.storeId);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const PATCH = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const { id } = await params;
    const parsedId = purchaseIdSchema.safeParse({ id });
    if (!parsedId.success) return NextResponse.json({ success: false, message: "Invalid purchase ID", errors: parsedId.error.flatten() }, { status: 400 });
    const storeId = z.cuid2().safeParse(request.nextUrl.searchParams.get("storeId"));
    if (!storeId.success) return NextResponse.json({ success: false, message: "Invalid store ID" }, { status: 400 });
    const body = await parseJsonBody(request, updatePurchaseSchema);
    if (!body.ok) return body.response;
    const user = await requireStorePermission(storeId.data, "inventory:manage");
    const data = await updatePurchase(id, user.organizationId, storeId.data, body.data);
    return NextResponse.json({ success: true, message: "Purchase updated", data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const DELETE = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const { id } = await params;
    const parsedId = purchaseIdSchema.safeParse({ id });
    if (!parsedId.success) return NextResponse.json({ success: false, message: "Invalid purchase ID" }, { status: 400 });
    const storeId = z.cuid2().safeParse(request.nextUrl.searchParams.get("storeId"));
    if (!storeId.success) return NextResponse.json({ success: false, message: "Invalid store ID" }, { status: 400 });
    const user = await requireStorePermission(storeId.data, "inventory:manage");
    const data = await cancelPurchase(id, user.organizationId, storeId.data, user.userId);
    return NextResponse.json({ success: true, message: "Purchase cancelled", data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
