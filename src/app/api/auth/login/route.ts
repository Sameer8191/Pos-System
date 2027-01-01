import { NextRequest, NextResponse } from "next/server";

import { loginUser } from "@/src/server/services/core/auth.service";

import { errorHandler } from "@/src/server/middleware/error-handler";
import { loginSchema } from "@/src/server/validators/core/auth.schema";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { getRequestIp, loginRateLimiting } from "@/src/server/middleware/rate-limit";
import { parseJsonBody } from "@/src/server/utils/request";

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);

    const parsed = await parseJsonBody(request, loginSchema);
    if (!parsed.ok) return parsed.response;

    const rateLimitResponse = await loginRateLimiting(request, parsed.data.email);
    if (rateLimitResponse) {
      return rateLimitResponse;
    }

    const user = await loginUser(parsed.data, {
      ipAddress: getRequestIp(request),
      userAgent: request.headers.get("user-agent"),
    });

    return NextResponse.json(
      {
        success: true,
        message: "Login successful",
        data: user,
      },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
