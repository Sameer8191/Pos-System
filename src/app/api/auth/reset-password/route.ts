import { NextRequest, NextResponse } from "next/server";
import { resetUserPassword } from "@/src/server/services/core/auth.service";
import { resetPasswordSchema } from "@/src/server/validators/core/auth.schema";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { parseJsonBody } from "@/src/server/utils/request";
import { errorHandler } from "@/src/server/middleware/error-handler";

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const parsed = await parseJsonBody(request, resetPasswordSchema);
    if (!parsed.ok) return parsed.response;
    await resetUserPassword(parsed.data);
    return NextResponse.json({ success: true, message: "Password reset" });
  } catch (error) {
    return errorHandler(error);
  }
};
