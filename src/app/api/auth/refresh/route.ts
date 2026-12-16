import { NextRequest, NextResponse } from "next/server";

import { errorHandler } from "@/src/server/middleware/error-handler";
import { refreshUserSession } from "@/src/server/services/core/auth.service";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    await refreshUserSession();

    return NextResponse.json(
      {
        success: true,
        message: "Session refreshed successfully",
      },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
