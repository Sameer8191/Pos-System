import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  createTenantSettingService,
  getTenantSettingsService,
} from "@/src/server/services/core/setting.service";
import { createTenantSettingSchema } from "@/src/server/validators/core/settings.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export async function GET() {
  try {
    const user = await requirePermission("settings:manage");
    const data = await getTenantSettingsService(user.organizationId);
    return NextResponse.json({ success: true, data });
  } catch (error) { return errorHandler(error); }
}

export async function POST(request: NextRequest) {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const parsed = await parseJsonBody(request, createTenantSettingSchema);
    if (!parsed.ok) return parsed.response;
    const data = await createTenantSettingService(user.organizationId, parsed.data.key, parsed.data.value);
    return NextResponse.json({ success: true, message: "Setting created successfully", data }, { status: 201 });
  } catch (error) { return errorHandler(error); }
}
