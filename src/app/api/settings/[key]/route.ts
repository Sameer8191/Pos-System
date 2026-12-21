import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  deleteTenantSettingService,
  getTenantSettingService,
  updateTenantSettingService,
} from "@/src/server/services/core/setting.service";
import { updateTenantSettingSchema } from "@/src/server/validators/core/settings.schema";
import { parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ key: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const user = await requirePermission("settings:manage");
    const { key } = await params;
    const data = await getTenantSettingService(user.organizationId, key);
    return NextResponse.json({ success: true, data });
  } catch (error) { return errorHandler(error); }
}

export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const { key } = await params;
    const parsed = await parseJsonBody(request, updateTenantSettingSchema);
    if (!parsed.ok) return parsed.response;
    const data = await updateTenantSettingService(user.organizationId, key, parsed.data.value);
    return NextResponse.json({ success: true, message: "Setting updated successfully", data });
  } catch (error) { return errorHandler(error); }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const { key } = await params;
    const data = await deleteTenantSettingService(user.organizationId, key);
    return NextResponse.json({ success: true, message: "Setting deleted successfully", data });
  } catch (error) { return errorHandler(error); }
}
