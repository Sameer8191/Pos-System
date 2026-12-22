import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  deleteStoreSettingService,
  getEffectiveStoreSettingService,
  updateStoreSettingService,
} from "@/src/server/services/core/setting.service";
import { updateStoreSettingSchema } from "@/src/server/validators/core/settings.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ storeId: string; key: string }> };

async function getParams(params: Context["params"]) {
  const { storeId, key } = await params;
  const valid = parseCuid2Param(storeId, "store ID");
  return valid.ok ? { storeId: valid.data, key } : { response: valid.response };
}

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const values = await getParams(params);
    if ("response" in values) return values.response;
    const user = await requireStorePermission(values.storeId, "settings:manage");
    const data = await getEffectiveStoreSettingService(user.organizationId, values.storeId, values.key);
    return NextResponse.json({ success: true, data: { key: values.key, ...data } });
  } catch (error) { return errorHandler(error); }
}

export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    assertSafeOrigin(request);
    const values = await getParams(params);
    if ("response" in values) return values.response;
    const user = await requireStorePermission(values.storeId, "settings:manage");
    const parsed = await parseJsonBody(request, updateStoreSettingSchema);
    if (!parsed.ok) return parsed.response;
    const data = await updateStoreSettingService(user.organizationId, values.storeId, values.key, parsed.data.value);
    return NextResponse.json({ success: true, message: "Store setting updated successfully", data });
  } catch (error) { return errorHandler(error); }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    assertSafeOrigin(request);
    const values = await getParams(params);
    if ("response" in values) return values.response;
    const user = await requireStorePermission(values.storeId, "settings:manage");
    const data = await deleteStoreSettingService(user.organizationId, values.storeId, values.key);
    return NextResponse.json({ success: true, message: "Store setting deleted successfully", data });
  } catch (error) { return errorHandler(error); }
}
