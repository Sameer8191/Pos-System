import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../server/auth/session", () => ({ getSession: vi.fn() }));

import { getSession } from "../../../../server/auth/session";
import {
  requireAnyPermission,
  requireAuth,
  requirePermission,
  requireRole,
} from "../../../../server/auth/guard";
import AppError from "../../../../server/utils/error";

const session = {
  userId: "user-1",
  organizationId: "tenant-1",
  tenantRole: "ADMIN" as const,
  sessionId: "session-1",
};

const guardMocks = vi.hoisted(() => ({ tenantFirst: vi.fn() }));
vi.mock("../../../../server/prisma/db", () => ({
  db: {
    orm: {
      public: {
        Tenant: { whereUnique: vi.fn(() => ({ first: guardMocks.tenantFirst })) },
      },
    },
  },
}));

describe("authentication guards", () => {
  beforeEach(() => {
    vi.mocked(getSession).mockReset();
    guardMocks.tenantFirst.mockResolvedValue({
      id: "tenant-1",
      isActive: true,
      deletedAt: null,
    });
  });

  it("returns an authenticated session and rejects missing sessions", async () => {
    vi.mocked(getSession).mockResolvedValue(session);
    await expect(requireAuth()).resolves.toEqual(session);

    vi.mocked(getSession).mockResolvedValue(null);
    await expect(requireAuth()).rejects.toMatchObject({
      message: "Authentication required",
      statusCode: 401,
    });
  });

  it("enforces role and permission requirements", async () => {
    vi.mocked(getSession).mockResolvedValue(session);
    await expect(requireRole(["OWNER", "ADMIN"])).resolves.toEqual(session);
    await expect(requirePermission("sales:create")).resolves.toEqual(session);
    await expect(
      requireAnyPermission(["reports:read", "settings:manage"]),
    ).resolves.toEqual(session);

    vi.mocked(getSession).mockResolvedValue({
      ...session,
      tenantRole: "MEMBER",
    });
    await expect(requireRole(["ADMIN"])).rejects.toBeInstanceOf(AppError);
    await expect(requirePermission("sales:create")).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      requireAnyPermission(["reports:read", "settings:manage"]),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
