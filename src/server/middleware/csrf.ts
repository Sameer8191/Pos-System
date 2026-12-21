import "server-only";
import type { NextRequest } from "next/server";
import AppError from "../utils/error";

const normalizeOrigin = (value: string): string | null => {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
};

export const assertSafeOrigin = (request: NextRequest): void => {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    throw new AppError("Cross-site request rejected", 403);
  }

  const origin = request.headers.get("origin");
  if (!origin) {
    if (process.env.NODE_ENV === "production") {
      throw new AppError("Invalid request origin", 403);
    }
    return;
  }

  const normalizedOrigin = normalizeOrigin(origin);
  if (!normalizedOrigin) {
    throw new AppError("Invalid request origin", 403);
  }

  const trustedOrigins = (process.env.TRUSTED_ORIGINS ?? "")
    .split(",")
    .map((value) => normalizeOrigin(value.trim()))
    .filter((value): value is string => value !== null);

  if (
    normalizedOrigin !== request.nextUrl.origin &&
    !trustedOrigins.includes(normalizedOrigin)
  ) {
    throw new AppError("Cross-site request rejected", 403);
  }
};
