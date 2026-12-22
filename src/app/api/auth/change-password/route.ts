import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/src/server/middleware/with-auth";
import { changeUserPassword } from "@/src/server/services/core/auth.service";
import { changePasswordSchema } from "@/src/server/validators/core/auth.schema";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { parseJsonBody } from "@/src/server/utils/request";

export const POST = withAuth(async (request: NextRequest, user) => {
  assertSafeOrigin(request);
  const parsed = await parseJsonBody(request, changePasswordSchema);
  if (!parsed.ok) return parsed.response;
  await changeUserPassword(user.userId, parsed.data);
  return NextResponse.json({ success: true, message: "Password changed" });
});
