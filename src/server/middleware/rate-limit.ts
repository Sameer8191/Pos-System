import "server-only";
import { RateLimiterRedis, RateLimiterRes } from "rate-limiter-flexible";
import { isIP } from "node:net";
import { redis } from "../lib/redis";
import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";

// Set this to the number of trusted proxies that append to X-Forwarded-For.
// Without it, client-supplied forwarding headers are not treated as an IP.
const getTrustedProxyHops = () =>
  Number(process.env.TRUSTED_PROXY_HOPS ?? 0);

const generalLimiter = new RateLimiterRedis({
  storeClient: redis,
  keyPrefix: "rate-limit",
  points: 100,
  duration: 60,
});

const loginIpLimiter = new RateLimiterRedis({
  storeClient: redis,
  keyPrefix: "login-ip-rate-limit",
  points: 10,
  duration: 15 * 60,
  blockDuration: 15,
});
const loginAccountFailureLimiter = new RateLimiterRedis({
  storeClient: redis,
  keyPrefix: "login-account-rate-limit",
  points: 10,
  duration: 15 * 60,
  blockDuration: 15 * 60,
});
const pinDeviceLimiter = new RateLimiterRedis({
  storeClient: redis,
  keyPrefix: "cashier-pin-device-rate-limit",
  points: 10,
  duration: 15 * 60,
  blockDuration: 15 * 60,
});

export const getRequestIp = (req: NextRequest): string | null => {
  const trustedProxyHops = getTrustedProxyHops();
  if (!Number.isSafeInteger(trustedProxyHops) || trustedProxyHops < 1) {
    return null;
  }

  const forwardedFor = req.headers.get("x-forwarded-for");
  if (!forwardedFor) return null;

  const addresses = forwardedFor
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);
  // X-Forwarded-For is ordered client-first, followed by each proxy.
  const clientAddressIndex = addresses.length - trustedProxyHops;

  if (clientAddressIndex < 0) return null;

  const clientAddress = addresses[clientAddressIndex];
  return isIP(clientAddress) ? clientAddress : null;
};

export const rateLimiting = async (req: NextRequest):Promise<NextResponse | null> => {
  const clientIp = getRequestIp(req);
  if (!clientIp && process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { success: false, message: "Rate limiting client IP is not configured" },
      { status: 503 },
    );
  }

  try {
    await generalLimiter.consume(clientIp ?? "development-local");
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

export const routeRateLimiting = (req: NextRequest) =>
  req.headers.get("x-next-rate-limit-checked") === "1" ? Promise.resolve(null) : rateLimiting(req);

export const loginRateLimiting = async (
  req: NextRequest,
  email?: string,
): Promise<NextResponse | null> => {
  void email; // Account attempts are counted only after a failed password check.
  const ip = getRequestIp(req);
  if (!ip && process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { success: false, message: "Rate limiting client IP is not configured" },
      { status: 503 },
    );
  }
  try {
    await loginIpLimiter.consume(ip ?? "development-local");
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

export const failedLoginRateLimiting = async (email: string): Promise<boolean> => {
  const accountKey = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
  try {
    await loginAccountFailureLimiter.consume(accountKey);
    return false;
  } catch (error: unknown) {
    if (error instanceof RateLimiterRes) return true;
    throw error;
  }
};

export const pinDeviceRateLimiting = async (deviceId: string, userId: string): Promise<NextResponse | null> => {
  try {
    await pinDeviceLimiter.consume(`${deviceId}:${userId}`);
    return null;
  } catch (error: unknown) {
    if (error instanceof RateLimiterRes) {
      return NextResponse.json({ success: false, message: "Too many PIN attempts. Try again later." }, { status: 429 });
    }
    return NextResponse.json({ success: false, message: "Service Unavailable" }, { status: 503 });
  }
};
