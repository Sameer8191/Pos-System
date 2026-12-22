import { NextRequest, NextResponse } from "next/server";
import { requestPasswordReset } from "@/src/server/services/core/auth.service";
import { forgotPasswordSchema } from "@/src/server/validators/core/auth.schema";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { parseJsonBody } from "@/src/server/utils/request";
import { errorHandler } from "@/src/server/middleware/error-handler";

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const parsed = await parseJsonBody(request, forgotPasswordSchema);
    if (!parsed.ok) return parsed.response;
    await requestPasswordReset(parsed.data);
    return NextResponse.json({ success: true, message: "If the account exists, password reset instructions will be sent." });
  } catch (error) {
    return errorHandler(error);
  }
};
