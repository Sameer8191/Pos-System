import { NextRequest, NextResponse } from "next/server";
import { requireAnyStorePermission, requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createUnit, getUnitsByTenantId } from "@/src/server/services/catalog/unit.service";
import { createUnitSchema } from "@/src/server/validators/catalog/unit.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const GET = async () => {
  try {
    const user = await requireAnyStorePermission("products:read");
    return NextResponse.json({ success: true, data: await getUnitsByTenantId(user.organizationId) }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const parsed = await parseJsonBody(request, createUnitSchema);
    if (!parsed.ok) return parsed.response;
    const unit = await createUnit(parsed.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Unit created successfully", data: unit }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
