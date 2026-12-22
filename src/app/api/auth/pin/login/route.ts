import { NextRequest, NextResponse } from "next/server";
import { loginWithPin } from "@/src/server/services/core/auth.service";
import { pinLoginSchema } from "@/src/server/validators/core/auth.schema";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { getRequestIp, loginRateLimiting, pinDeviceRateLimiting } from "@/src/server/middleware/rate-limit";
import { parseJsonBody } from "@/src/server/utils/request";
export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const parsed = await parseJsonBody(request, pinLoginSchema);
    if (!parsed.ok) return parsed.response;
    const ipLimit = await loginRateLimiting(request);
    if (ipLimit) return ipLimit;
    const deviceLimit = await pinDeviceRateLimiting(parsed.data.deviceId, parsed.data.userId);
    if (deviceLimit) return deviceLimit;
    const user = await loginWithPin(parsed.data, { ipAddress: getRequestIp(request), userAgent: request.headers.get("user-agent") });
    return NextResponse.json({ success: true, message: "Cashier signed in", data: user }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
