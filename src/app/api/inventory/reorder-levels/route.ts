import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { updateReorderLevel } from "@/src/server/services/inventory/inventory.service";
import { updateReorderLevelSchema } from "@/src/server/validators/inventory/inventory.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const PUT = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const parsed = await parseJsonBody(request, updateReorderLevelSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "inventory:manage");
    const data = await updateReorderLevel(parsed.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Reorder level updated", data }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};
