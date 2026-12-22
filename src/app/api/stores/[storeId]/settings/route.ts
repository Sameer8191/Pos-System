import { NextRequest, NextResponse } from "next/server";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  createStoreSettingService,
  getEffectiveStoreSettingsService,
} from "@/src/server/services/core/setting.service";
import { createStoreSettingSchema } from "@/src/server/validators/core/settings.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ storeId: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const { storeId } = await params;
    const valid = parseCuid2Param(storeId, "store ID");
    if (!valid.ok) return valid.response;
    const user = await requireStorePermission(valid.data, "settings:manage");
    const data = await getEffectiveStoreSettingsService(user.organizationId, valid.data);
    return NextResponse.json({ success: true, data });
  } catch (error) { return errorHandler(error); }
}

export async function POST(request: NextRequest, { params }: Context) {
  try {
    assertSafeOrigin(request);
    const { storeId } = await params;
    const valid = parseCuid2Param(storeId, "store ID");
    if (!valid.ok) return valid.response;
    const user = await requireStorePermission(valid.data, "settings:manage");
    const parsed = await parseJsonBody(request, createStoreSettingSchema);
    if (!parsed.ok) return parsed.response;
    const data = await createStoreSettingService(user.organizationId, valid.data, parsed.data.key, parsed.data.value);
    return NextResponse.json({ success: true, message: "Store setting created successfully", data }, { status: 201 });
  } catch (error) { return errorHandler(error); }
}
