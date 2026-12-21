import { NextRequest } from "next/server";
import { requireAuth, requireStorePermission } from "@/src/server/auth/guard";
import { createSSEResponse } from "@/src/server/realtime/sse-manager";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseCuid2Param } from "@/src/server/utils/request";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const storeId = request.nextUrl.searchParams.get("storeId");
    const deviceId = request.nextUrl.searchParams.get("deviceId") ?? undefined;
    let user;
    if (storeId) {
      const valid = parseCuid2Param(storeId, "store ID");
      if (!valid.ok) return valid.response;
      user = await requireStorePermission(valid.data, "sales:read");
    } else {
      user = await requireAuth();
    }

    if (deviceId && deviceId.length > 128) {
      return Response.json({ success: false, message: "Invalid device ID" }, { status: 400 });
    }

    return await createSSEResponse({
      tenantId: user.organizationId,
      storeId,
      userId: user.userId,
      deviceId,
    }, { signal: request.signal });
  } catch (error) { return errorHandler(error); }
}
