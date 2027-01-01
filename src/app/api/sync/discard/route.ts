import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting } from "@/src/server/middleware/rate-limit";
import { parseJsonBody } from "@/src/server/utils/request";
import { createAuditLog } from "@/src/server/repositories/core/audit-log.repo";

const schema = z.strictObject({ storeId: z.cuid2(), operationId: z.string().uuid() });

export async function POST(request: NextRequest) {
  try {
    assertSafeOrigin(request);
    const limited = await routeRateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, schema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sync:manage");
    await createAuditLog({
      tenantId: user.organizationId, storeId: parsed.data.storeId, userId: user.userId,
      deviceId: null, action: "sync.discarded", entityType: "SyncOperation",
      entityId: parsed.data.operationId, metadata: {}, ipAddress: null,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorHandler(error);
  }
}
