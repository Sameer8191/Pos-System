import { NextRequest, NextResponse } from "next/server";
import { requireAnyStorePermission, requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { deleteCategory, getCategory, updateCategory } from "@/src/server/services/catalog/category.service";
import { updateCategorySchema } from "@/src/server/validators/catalog/category.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type RouteContext = { params: Promise<{ id: string }> };
export const GET = async (_request: NextRequest, { params }: RouteContext) => {
  try {
    const user = await requireAnyStorePermission("products:read");
    const { id } = await params;
    const parsedId = parseCuid2Param(id, "category ID");
    if (!parsedId.ok) return parsedId.response;
    return NextResponse.json({ success: true, data: await getCategory(parsedId.data, user.organizationId) }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
export const PATCH = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { id } = await params;
    const parsedId = parseCuid2Param(id, "category ID");
    if (!parsedId.ok) return parsedId.response;
    const parsed = await parseJsonBody(request, updateCategorySchema);
    if (!parsed.ok) return parsed.response;
    const category = await updateCategory(parsedId.data, user.organizationId, parsed.data);
    return NextResponse.json({ success: true, message: "Category updated successfully", data: category }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
export const DELETE = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { id } = await params;
    const parsedId = parseCuid2Param(id, "category ID");
    if (!parsedId.ok) return parsedId.response;
    await deleteCategory(parsedId.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Category deleted successfully" }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
