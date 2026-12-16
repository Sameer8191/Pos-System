import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/server/services/core/auth.service", () => ({ logoutUser: vi.fn() }));
vi.mock("@/src/server/middleware/csrf", () => ({ assertSafeOrigin: vi.fn() }));

import { NextRequest } from "next/server";
import { logoutUser } from "@/src/server/services/core/auth.service";
import { POST } from "@/src/app/api/auth/logout/route";

describe("POST /api/auth/logout", () => {
  beforeEach(() => vi.resetAllMocks());

  it("clears the current user's session and returns success", async () => {
    const response = await POST(
      new NextRequest("https://pos.example/api/auth/logout", { method: "POST" }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      message: "Logout successful",
    });
    expect(logoutUser).toHaveBeenCalledOnce();
  });
});
