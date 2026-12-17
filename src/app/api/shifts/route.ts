import { NextRequest, NextResponse } from "next/server";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { listShifts, openShift } from "@/src/server/services/operations/shift.service";
import { openShiftSchema, shiftQuerySchema } from "@/src/server/validators/operations/shift.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const GET = async (request: NextRequest) => {
  try {
    const query = shiftQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ success: false, message: "Invalid query", errors: query.error.flatten() }, { status: 400 });
    const user = query.data.storeId ? await requireStorePermission(query.data.storeId, "sales:read") : await requirePermission("sales:read");
    const data = await listShifts(user.organizationId, query.data);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const parsed = await parseJsonBody(request, openShiftSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    const data = await openShift(parsed.data, user.organizationId, user.userId);
    return NextResponse.json({ success: true, message: "Shift opened", data }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
