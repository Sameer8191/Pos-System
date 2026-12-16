import { errorHandler } from "@/src/server/middleware/error-handler";
import { logoutUser } from "@/src/server/services/core/auth.service";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    await logoutUser();

    return NextResponse.json(
      {
        success: true,
        message: "Logout successful",
      },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
