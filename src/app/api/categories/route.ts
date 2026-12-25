import { NextRequest, NextResponse } from "next/server";
import { requireAnyStorePermission, requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createCategory, getCategoriesByTenantId } from "@/src/server/services/catalog/category.service";
import { createCategorySchema } from "@/src/server/validators/catalog/category.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const GET = async () => {
  try {
    const user = await requireAnyStorePermission("products:read");
    return NextResponse.json({ success: true, data: await getCategoriesByTenantId(user.organizationId) }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const parsed = await parseJsonBody(request, createCategorySchema);
    if (!parsed.ok) return parsed.response;
    const category = await createCategory(parsed.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Category created successfully", data: category }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
