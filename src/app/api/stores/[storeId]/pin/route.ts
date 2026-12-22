import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { setCashierPin } from "@/src/server/services/core/auth.service";
import { pinSetupSchema } from "@/src/server/validators/core/auth.schema";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseJsonBody } from "@/src/server/utils/request";
export const PUT = async (request: NextRequest, { params }: { params: Promise<{ storeId: string }> }) => {
  try {
    assertSafeOrigin(request);
    const { storeId } = await params;
    const user = await requireStorePermission(storeId, "sales:create");
    const parsed = await parseJsonBody(request, pinSetupSchema);
    if (!parsed.ok) return parsed.response;
    await setCashierPin(user.userId, storeId, user.organizationId, parsed.data);
    return NextResponse.json({ success: true, message: "Cashier PIN updated" });
  } catch (error) { return errorHandler(error); }
};
