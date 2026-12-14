import { beforeEach, describe, expect, it, vi } from "vitest";

const sessionMocks = vi.hoisted(() => ({
  cookieStore: {
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  },
  cookies: vi.fn(),
  whereUnique: vi.fn(),
  create: vi.fn(),
  first: vi.fn(),
  deleteSession: vi.fn(),
  update: vi.fn(),
  verifyAccessToken: vi.fn(),
  findUserById: vi.fn(),
  findTenantById: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: sessionMocks.cookies,
}));
vi.mock("../../../../server/prisma/db", () => ({
  db: {
    orm: {
      public: {
        Session: {
          whereUnique: sessionMocks.whereUnique,
          create: sessionMocks.create,
        },
      },
    },
  },
}));
vi.mock("../../../../server/auth/jwt", () => ({
  generateAccessToken: vi.fn(),
  generateRefreshToken: vi.fn(),
  hashRefreshToken: vi.fn(),
  verifyAccessToken: sessionMocks.verifyAccessToken,
  getAccessTokenMaxAge: vi.fn(),
}));
vi.mock("../../../../server/repositories/core/user.repo", () => ({
  findUserById: sessionMocks.findUserById,
}));
vi.mock("../../../../server/repositories/core/tenant.repo", () => ({
  findTenantById: sessionMocks.findTenantById,
}));

import {
  createSession,
  getSession,
  refreshSession,
} from "../../../../server/auth/session";

describe("session lookup", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    sessionMocks.cookies.mockResolvedValue(sessionMocks.cookieStore);
    sessionMocks.whereUnique.mockReturnValue({
      first: sessionMocks.first,
      delete: sessionMocks.deleteSession,
      update: sessionMocks.update,
    });
  });

  it("returns null without an access cookie and does not query session data", async () => {
    sessionMocks.cookieStore.get.mockReturnValue(undefined);

    await expect(getSession()).resolves.toBeNull();
    expect(sessionMocks.verifyAccessToken).not.toHaveBeenCalled();
    expect(sessionMocks.whereUnique).not.toHaveBeenCalled();
  });

  it("returns claims for an active session and the user's current tenant role", async () => {
    const tokenPayload = {
      userId: "user-1",
      organizationId: "tenant-1",
      tenantRole: "MEMBER",
      sessionId: "session-1",
    };
    sessionMocks.cookieStore.get.mockReturnValue({ value: "signed-token" });
    sessionMocks.verifyAccessToken.mockResolvedValue(tokenPayload);
    sessionMocks.first.mockResolvedValue({
      id: "session-1",
      userId: "user-1",
      tenantId: "tenant-1",
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    });
    sessionMocks.findUserById.mockResolvedValue({
      id: "user-1",
      isActive: true,
      tenantId: "tenant-1",
      tenantRole: "ADMIN",
    });
    sessionMocks.findTenantById.mockResolvedValue({
      id: "tenant-1",
      isActive: true,
      deletedAt: null,
    });

    await expect(getSession()).resolves.toEqual({
      ...tokenPayload,
      tenantRole: "ADMIN",
      organizationId: "tenant-1",
    });
  });

  it("creates a session with the tenant required by the database schema", async () => {
    sessionMocks.create.mockResolvedValue({ id: "session-1" });
    sessionMocks.cookieStore.get.mockReturnValue(undefined);
    const {
      generateAccessToken,
      generateRefreshToken,
      hashRefreshToken,
      getAccessTokenMaxAge,
    } = await import("../../../../server/auth/jwt");
    vi.mocked(generateRefreshToken).mockReturnValue("refresh-token");
    vi.mocked(hashRefreshToken).mockReturnValue("hashed-refresh-token");
    vi.mocked(generateAccessToken).mockResolvedValue("access-token");
    vi.mocked(getAccessTokenMaxAge).mockReturnValue(900);

    await createSession({
      userId: "user-1",
      organizationId: "tenant-1",
      tenantRole: "ADMIN",
    });

    expect(sessionMocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        userId: "user-1",
        tokenHash: "hashed-refresh-token",
      }),
    );
  });

  it("rejects revoked access sessions", async () => {
    sessionMocks.cookieStore.get.mockReturnValue({ value: "signed-token" });
    sessionMocks.verifyAccessToken.mockResolvedValue({
      userId: "user-1",
      organizationId: "tenant-1",
      tenantRole: "ADMIN",
      sessionId: "session-1",
    });
    sessionMocks.first.mockResolvedValue({
      id: "session-1",
      userId: "user-1",
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    });

    await expect(getSession()).resolves.toBeNull();
    expect(sessionMocks.findUserById).not.toHaveBeenCalled();
    expect(sessionMocks.deleteSession).not.toHaveBeenCalled();
  });

  it("rejects revoked refresh sessions and clears the cookies", async () => {
    sessionMocks.cookieStore.get.mockReturnValue({ value: "refresh-token" });
    sessionMocks.first.mockResolvedValue({
      id: "session-1",
      userId: "user-1",
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    });

    await expect(refreshSession()).resolves.toBeNull();
    expect(sessionMocks.update).not.toHaveBeenCalled();
    expect(sessionMocks.cookieStore.delete).toHaveBeenCalledWith("access_token");
    expect(sessionMocks.cookieStore.delete).toHaveBeenCalledWith("refresh_token");
  });

  it("deletes a session whose user does not match the token", async () => {
    sessionMocks.cookieStore.get.mockReturnValue({ value: "signed-token" });
    sessionMocks.verifyAccessToken.mockResolvedValue({
      userId: "user-1",
      organizationId: "tenant-1",
      tenantRole: "ADMIN",
      sessionId: "session-1",
    });
    sessionMocks.first.mockResolvedValue({
      id: "session-1",
      userId: "another-user",
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    });

    await expect(getSession()).resolves.toBeNull();
    expect(sessionMocks.deleteSession).toHaveBeenCalledOnce();
  });
});
