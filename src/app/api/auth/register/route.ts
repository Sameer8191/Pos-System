import { NextRequest, NextResponse } from "next/server";
import { registerFirstOwner } from "@/src/server/services/core/tenant.service";
import { initialSetupSchema } from "@/src/server/validators/core/auth.schema";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { loginRateLimiting } from "@/src/server/middleware/rate-limit";
import { parseJsonBody } from "@/src/server/utils/request";

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const limited = await loginRateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, initialSetupSchema);
    if (!parsed.ok) return parsed.response;
    const data = await registerFirstOwner(parsed.data);
    return NextResponse.json({ success: true, message: "POS setup completed", data }, { status: 201 });
  } catch (error) {
    return errorHandler(error);
  }
};
