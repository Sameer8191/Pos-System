import "server-only";

import { type NextRequest, NextResponse } from "next/server";

import { requireAuth } from "../auth/guard";
import type { JWTPayload } from "../auth/jwt";
import { errorHandler } from "./error-handler";

export type AuthenticationHandler = (
  request: NextRequest,
  user: JWTPayload,
) => Promise<NextResponse>;

export const withAuth = (auth: AuthenticationHandler) => {
  return async (request: NextRequest): Promise<NextResponse> => {
    try {
      const user = await requireAuth();
      return await auth(request, user);
    } catch (error) {
      return errorHandler(error);
    }
  };
};
