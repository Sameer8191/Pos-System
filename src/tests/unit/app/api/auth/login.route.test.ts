import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/server/services/core/auth.service", () => ({ loginUser: vi.fn() }));
vi.mock("@/src/server/middleware/csrf", () => ({ assertSafeOrigin: vi.fn() }));
vi.mock("@/src/server/middleware/rate-limit", () => ({
  getRequestIp: vi.fn(() => null),
  loginRateLimiting: vi.fn(),
}));

import { NextRequest, NextResponse } from "next/server";
import { loginUser } from "@/src/server/services/core/auth.service";
import { getRequestIp, loginRateLimiting } from "@/src/server/middleware/rate-limit";
import { POST } from "@/src/app/api/auth/login/route";

describe("POST /api/auth/login", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getRequestIp).mockReturnValue(null);
    vi.mocked(loginRateLimiting).mockResolvedValue(null);
  });

  it("validates and normalizes login data before authenticating", async () => {
    vi.mocked(loginUser).mockResolvedValue({
      id: "user-1",
      name: "Alex",
      email: "alex@example.com",
      tenantRole: "ADMIN",
      tenantId: "tenant-1",
    });
    const request = new NextRequest("https://pos.example/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "ALEX@EXAMPLE.COM", password: "secret" }),
      headers: { "content-type": "application/json" },
    });

    const response = await POST(request);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      message: "Login successful",
      data: { id: "user-1" },
    });
    expect(loginUser).toHaveBeenCalledWith(
      { email: "alex@example.com", password: "secret" },
      { ipAddress: null, userAgent: request.headers.get("user-agent") },
    );
    expect(loginRateLimiting).toHaveBeenCalledWith(request, expect.any(String));
  });

  it("rejects malformed or invalid request bodies before login", async () => {
    const malformed = new NextRequest("https://pos.example/api/auth/login", {
      method: "POST",
      body: "{",
    });
    const invalid = new NextRequest("https://pos.example/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "bad", password: "" }),
    });

    expect((await POST(malformed)).status).toBe(400);
    const invalidResponse = await POST(invalid);
    expect(invalidResponse.status).toBe(400);
    await expect(invalidResponse.json()).resolves.toMatchObject({
      message: "Validation failed",
    });
    expect(loginUser).not.toHaveBeenCalled();
  });

  it("returns the rate-limit response without calling login", async () => {
    const throttled = NextResponse.json(
      { message: "Too many login attempts" },
      { status: 429 },
    );
    vi.mocked(loginRateLimiting).mockResolvedValue(throttled);
    const request = new NextRequest("https://pos.example/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email: "alex@example.com", password: "secret" }),
    });

    const response = await POST(request);

    expect(response).toBe(throttled);
    expect(loginUser).not.toHaveBeenCalled();
  });
});
