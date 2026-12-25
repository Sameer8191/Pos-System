import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { receiveStock } from "@/src/server/services/inventory/inventory.service";
import { receiveStockSchema } from "@/src/server/validators/inventory/inventory.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, receiveStockSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "inventory:manage");
    const data = await receiveStock(parsed.data, user.organizationId, user.userId);
    return NextResponse.json({ success: true, message: "Stock received", data }, { status: 201 });
  } catch (error) {
    return errorHandler(error);
  }
};
