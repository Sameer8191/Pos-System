import { beforeEach, describe, expect, it, vi } from "vitest";

const sessionMocks = vi.hoisted(() => ({
  cookieStore: {
    get: vi.fn(),
    set: vi.fn(),
    delete: vi.fn(),
  },
  cookies: vi.fn(),
  whereUnique: vi.fn(),
  first: vi.fn(),
  deleteSession: vi.fn(),
  update: vi.fn(),
  verifyAccessToken: vi.fn(),
  findUserById: vi.fn(),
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
vi.mock("../../../../server/repositories/user.repo", () => ({
  findUserById: sessionMocks.findUserById,
}));

import { getSession } from "../../../../server/auth/session";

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
      expiresAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    });
    sessionMocks.findUserById.mockResolvedValue({
      id: "user-1",
      isActive: true,
      tenantId: "tenant-1",
      tenantRole: "ADMIN",
    });

    await expect(getSession()).resolves.toEqual({
      ...tokenPayload,
      tenantRole: "ADMIN",
      organizationId: "tenant-1",
    });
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
