import { RateLimiterRedis, RateLimiterRes } from "rate-limiter-flexible";
import { redis } from "../lib/redis";
import { NextRequest, NextResponse } from "next/server";

const generalLimiter = new RateLimiterRedis({
  storeClient: redis,
  keyPrefix: "rate-limit",
  points: 100,
  duration: 60,
});

const loginLimiter = new RateLimiterRedis({
  storeClient: redis,
  keyPrefix: "login-rate-limit",
  points: 10,
  duration: 15 * 60,
  blockDuration: 15 * 60,
});

const getRequestIp = (req: NextRequest): string =>
  req.headers
    .get("x-forwarded-for")
    ?.split(",")[0]
    ?.trim() || req.headers.get("x-real-ip")?.trim() || "unknown";

export const rateLimiting = async (req: NextRequest):Promise<NextResponse | null> => {
  try {
    await generalLimiter.consume(getRequestIp(req));
    return null;
  } catch (error: unknown) {
    if (error instanceof RateLimiterRes) {
      return NextResponse.json(
        {
          success: false,
          message: "Too many requests",
          remainingPoints: error.remainingPoints,
          timeUntilReset: error.msBeforeNext,
        },
        { status: 429 },
      );
    }
    return NextResponse.json(
      {
        success: false,
        message: "Service Unavailable",
      },
      { status: 503 },
    );
  }
};

export const loginRateLimiting = async (
  req: NextRequest,
  email: string,
): Promise<NextResponse | null> => {
  const key = `${getRequestIp(req)}:${email.trim().toLowerCase()}`;
  try {
    await loginLimiter.consume(key);
    return null;
  } catch (error: unknown) {
    if (error instanceof RateLimiterRes) {
      return NextResponse.json(
        {
          success: false,
          message: "Too many login attempts",
          retryAfterSeconds: Math.ceil(error.msBeforeNext / 1000),
        },
        { status: 429 },
      );
    }
    return NextResponse.json(
      {
        success: false,
        message: "Service Unavailable",
      },
      { status: 503 },
    );
  }
};
