import { NextRequest, NextResponse } from "next/server";
import { requireAnyStorePermission, requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { deleteUnit, getUnit, updateUnit } from "@/src/server/services/catalog/unit.service";
import { updateUnitSchema } from "@/src/server/validators/catalog/unit.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type RouteContext = { params: Promise<{ id: string }> };
export const GET = async (_request: NextRequest, { params }: RouteContext) => {
  try {
    const user = await requireAnyStorePermission("products:read");
    const { id } = await params;
    const parsedId = parseCuid2Param(id, "unit ID");
    if (!parsedId.ok) return parsedId.response;
    return NextResponse.json({ success: true, data: await getUnit(parsedId.data, user.organizationId) }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
export const PATCH = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { id } = await params;
    const parsedId = parseCuid2Param(id, "unit ID");
    if (!parsedId.ok) return parsedId.response;
    const parsed = await parseJsonBody(request, updateUnitSchema);
    if (!parsed.ok) return parsed.response;
    const unit = await updateUnit(parsedId.data, user.organizationId, parsed.data);
    return NextResponse.json({ success: true, message: "Unit updated successfully", data: unit }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
export const DELETE = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { id } = await params;
    const parsedId = parseCuid2Param(id, "unit ID");
    if (!parsedId.ok) return parsedId.response;
    await deleteUnit(parsedId.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Unit deleted successfully" }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
