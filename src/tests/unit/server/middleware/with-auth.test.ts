import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../server/auth/guard", () => ({ requireAuth: vi.fn() }));

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "../../../../server/auth/guard";
import { withAuth } from "../../../../server/middleware/with-auth";
import AppError from "../../../../server/utils/error";

describe("withAuth", () => {
  beforeEach(() => {
    vi.mocked(requireAuth).mockReset();
  });

  it("calls the handler with the authenticated user", async () => {
    const user = {
      userId: "user-1",
      organizationId: "tenant-1",
      tenantRole: "ADMIN" as const,
      sessionId: "session-1",
    };
    vi.mocked(requireAuth).mockResolvedValue(user);
    const handler = vi.fn(async (_request, authenticatedUser) =>
      NextResponse.json({ id: authenticatedUser.userId }),
    );

    const response = await withAuth(handler)(
      new NextRequest("https://pos.example/api"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ id: "user-1" });
    expect(handler).toHaveBeenCalledOnce();
  });

  it("formats authentication failures without invoking the handler", async () => {
    vi.mocked(requireAuth).mockRejectedValue(
      new AppError("Authentication required", 401),
    );
    const handler = vi.fn();
    const response = await withAuth(handler)(
      new NextRequest("https://pos.example/api"),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      message: "Authentication required",
    });
    expect(handler).not.toHaveBeenCalled();
  });
});
