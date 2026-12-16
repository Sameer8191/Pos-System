import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/server/services/core/auth.service", () => ({
  refreshUserSession: vi.fn(),
}));
vi.mock("@/src/server/middleware/csrf", () => ({ assertSafeOrigin: vi.fn() }));

import { NextRequest } from "next/server";
import { refreshUserSession } from "@/src/server/services/core/auth.service";
import { POST } from "@/src/app/api/auth/refresh/route";

describe("POST /api/auth/refresh", () => {
  beforeEach(() => vi.resetAllMocks());

  it("refreshes the session and returns success", async () => {
    vi.mocked(refreshUserSession).mockResolvedValue({
      userId: "user-1",
      organizationId: "tenant-1",
      tenantRole: "ADMIN",
    });
    const response = await POST(
      new NextRequest("https://pos.example/api/auth/refresh", {
        method: "POST",
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      message: "Session refreshed successfully",
    });
  });
});
