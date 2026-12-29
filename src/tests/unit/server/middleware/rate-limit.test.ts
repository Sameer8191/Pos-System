import { beforeEach, describe, expect, it, vi } from "vitest";

const limiterMocks = vi.hoisted(() => ({
  consume: vi.fn(),
  configurations: [] as Record<string, unknown>[],
}));

vi.mock("rate-limiter-flexible", () => ({
  RateLimiterRedis: class {
    constructor(configuration: Record<string, unknown>) {
      limiterMocks.configurations.push(configuration);
    }

    consume = limiterMocks.consume;
  },
  RateLimiterRes: class extends Error {
    remainingPoints = 0;
    msBeforeNext = 1500;
  },
}));
vi.mock("../../../../server/lib/redis", () => ({ redis: {} }));

import { NextRequest } from "next/server";
import { RateLimiterRes } from "rate-limiter-flexible";
import {
  loginRateLimiting,
  rateLimiting,
} from "../../../../server/middleware/rate-limit";

describe("rate limiting middleware", () => {
  beforeEach(() => {
    limiterMocks.consume.mockReset();
    vi.unstubAllEnvs();
  });

  it("does not trust forwarded IP headers without trusted proxy configuration", async () => {
    vi.stubEnv("NODE_ENV", "production");
    limiterMocks.consume.mockResolvedValue(undefined);
    const request = new NextRequest("https://pos.example/api", {
      headers: { "x-forwarded-for": " 203.0.113.8, 10.0.0.2" },
    });

    const unavailable = await rateLimiting(request);

    expect(unavailable?.status).toBe(503);
    expect(limiterMocks.consume).not.toHaveBeenCalled();
  });

  it("uses the address immediately before the configured trusted proxies", async () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    limiterMocks.consume.mockResolvedValue(undefined);
    const request = new NextRequest("https://pos.example/api", {
      headers: { "x-forwarded-for": "198.51.100.99, 203.0.113.8" },
    });

    await expect(rateLimiting(request)).resolves.toBeNull();
    expect(limiterMocks.consume).toHaveBeenCalledWith("203.0.113.8");
  });

  it("supports a proxy that forwards only the client address", async () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    limiterMocks.consume.mockResolvedValue(undefined);
    const request = new NextRequest("https://pos.example/api", {
      headers: { "x-forwarded-for": "203.0.113.8" },
    });

    await expect(rateLimiting(request)).resolves.toBeNull();
    expect(limiterMocks.consume).toHaveBeenCalledWith("203.0.113.8");
  });

  it("ignores a spoofed address prepended before the proxy-added client address", async () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    limiterMocks.consume.mockResolvedValue(undefined);
    const request = new NextRequest("https://pos.example/api", {
      headers: { "x-forwarded-for": "192.0.2.55, 203.0.113.8" },
    });

    await expect(rateLimiting(request)).resolves.toBeNull();
    expect(limiterMocks.consume).toHaveBeenCalledWith("203.0.113.8");
  });

  it("returns 429 for rate-limiter blocks and 503 for backend errors", async () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    const request = new NextRequest("https://pos.example/api", {
      headers: { "x-forwarded-for": "203.0.113.9" },
    });
    limiterMocks.consume.mockRejectedValue(new RateLimiterRes());
    const blocked = await rateLimiting(request);

    expect(blocked?.status).toBe(429);
    await expect(blocked?.json()).resolves.toMatchObject({
      message: "Too many requests",
      remainingPoints: 0,
    });

    limiterMocks.consume.mockRejectedValue(new Error("Redis unavailable"));
    const unavailable = await rateLimiting(request);
    expect(unavailable?.status).toBe(503);
  });

  it("uses the trusted client IP for login limits", async () => {
    vi.stubEnv("TRUSTED_PROXY_HOPS", "1");
    const request = new NextRequest("https://pos.example/api", {
      headers: { "x-forwarded-for": "203.0.113.10" },
    });
    limiterMocks.consume.mockRejectedValue(new RateLimiterRes());

    const blocked = await loginRateLimiting(request, "  USER@Example.com ");

    expect(limiterMocks.consume).toHaveBeenCalledTimes(1);
    expect(limiterMocks.consume).toHaveBeenCalledWith("203.0.113.10");
    expect(blocked?.status).toBe(429);
    await expect(blocked?.json()).resolves.toMatchObject({
      message: "Too many login attempts",
      retryAfterSeconds: 2,
    });
  });
});
