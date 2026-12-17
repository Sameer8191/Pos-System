import { NextRequest, NextResponse } from "next/server";
import { requireAuth, requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { closeShift, getShift } from "@/src/server/services/operations/shift.service";
import { closeShiftSchema, shiftIdSchema } from "@/src/server/validators/operations/shift.schema";
import { parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ id: string }> };

export const POST = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const { id } = await params;
    const parsedId = shiftIdSchema.safeParse({ id });
    if (!parsedId.success) return NextResponse.json({ success: false, message: "Invalid shift ID", errors: parsedId.error.flatten() }, { status: 400 });
    const body = await parseJsonBody(request, closeShiftSchema);
    if (!body.ok) return body.response;
    const session = await requireAuth();
    const shift = await getShift(id, session.organizationId);
    const user = await requireStorePermission(shift.storeId, "sales:create");
    const data = await closeShift(id, user.organizationId, user.userId, body.data);
    return NextResponse.json({ success: true, message: "Shift closed", data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
