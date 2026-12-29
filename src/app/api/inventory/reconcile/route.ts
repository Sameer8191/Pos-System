import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireRole } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { reconcileBalance } from "@/src/server/services/inventory/inventory.service";
import { parseJsonBody } from "@/src/server/utils/request";

const reconcileSchema = z.strictObject({ storeId: z.cuid2(), productId: z.cuid2() });

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, reconcileSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireRole(["OWNER", "ADMIN"]);
    const data = await reconcileBalance(parsed.data.storeId, parsed.data.productId, user.organizationId);
    return NextResponse.json({ success: true, message: data.corrected ? "Inventory balance reconciled" : "Inventory balance already matches its ledger", data }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};
