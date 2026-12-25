import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { adjustStock } from "@/src/server/services/inventory/inventory.service";
import { stockAdjustmentSchema } from "@/src/server/validators/inventory/stock.schema";
import { parseJsonBody } from "@/src/server/utils/request";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const rateLimitResponse = await rateLimiting(request);
    if (rateLimitResponse) return rateLimitResponse;
    const parsed = await parseJsonBody(request, stockAdjustmentSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "inventory:manage");
    const { quantity, adjustmentType, ...details } = parsed.data;
    const quantityDelta = `${adjustmentType === "OUT" ? "-" : ""}${quantity}`;
    const result = await adjustStock(
      { ...details, quantityDelta },
      user.organizationId,
      user.userId,
    );
    return NextResponse.json({ success: true, message: "Stock adjusted", data: result }, { status: 201 });
  } catch (error) {
    return errorHandler(error);
  }
};
