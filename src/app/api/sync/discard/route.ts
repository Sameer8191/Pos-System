import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting } from "@/src/server/middleware/rate-limit";
import { parseJsonBody } from "@/src/server/utils/request";

const schema = z.strictObject({ storeId: z.cuid2(), operationId: z.string().uuid() });

export async function POST(request: NextRequest) {
  try {
    assertSafeOrigin(request);
    const limited = await routeRateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, schema);
    if (!parsed.ok) return parsed.response;
    await requireStorePermission(parsed.data.storeId, "sync:manage");
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorHandler(error);
  }
}
