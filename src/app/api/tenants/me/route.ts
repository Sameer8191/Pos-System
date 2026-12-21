import { NextRequest, NextResponse } from "next/server";
import { requireAuth, requirePermission, requireRole } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  deactivateTenant,
  getTenantById,
  updateTenant,
} from "@/src/server/services/core/tenant.service";
import { updateTenantSchema } from "@/src/server/validators/core/tenant.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export async function GET() {
  try {
    const user = await requireAuth();
    const data = await getTenantById(user.organizationId);
    return NextResponse.json({ success: true, data });
  } catch (error) { return errorHandler(error); }
}

export async function PATCH(request: NextRequest) {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const parsed = await parseJsonBody(request, updateTenantSchema);
    if (!parsed.ok) return parsed.response;
    const data = await updateTenant(user.organizationId, parsed.data);
    return NextResponse.json({ success: true, message: "Tenant updated successfully", data });
  } catch (error) { return errorHandler(error); }
}

export async function DELETE(request: NextRequest) {
  try {
    assertSafeOrigin(request);
    const user = await requireRole(["OWNER"]);
    const data = await deactivateTenant(user.organizationId);
    return NextResponse.json({ success: true, message: "Tenant deactivated successfully", data });
  } catch (error) { return errorHandler(error); }
}
