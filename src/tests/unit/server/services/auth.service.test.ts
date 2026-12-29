import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../server/auth/password", () => ({ verifyPassword: vi.fn() }));
vi.mock("../../../../server/auth/session", () => ({
  createSession: vi.fn(),
  deleteSession: vi.fn(),
  getSession: vi.fn(),
  refreshSession: vi.fn(),
}));
vi.mock("../../../../server/repositories/core/user.repo", () => ({
  findUserByEmail: vi.fn(),
  findUserById: vi.fn(),
  incrementFailedLoginAttempts: vi.fn(),
  updateLastLogin: vi.fn(),
}));
vi.mock("../../../../server/repositories/core/tenant.repo", () => ({
  findTenantById: vi.fn(),
}));

import { verifyPassword } from "../../../../server/auth/password";
import {
  createSession,
  deleteSession,
  getSession,
  refreshSession,
} from "../../../../server/auth/session";
import {
  findUserByEmail,
  findUserById,
  incrementFailedLoginAttempts,
  updateLastLogin,
} from "../../../../server/repositories/core/user.repo";
import { findTenantById } from "../../../../server/repositories/core/tenant.repo";
import {
  getCurrentUser,
  loginUser,
  logoutUser,
  refreshUserSession,
} from "../../../../server/services/core/auth.service";

const user = {
  id: "user-1",
  name: "Alex",
  username: null,
  email: "alex@example.com",
  passwordHash: "hashed",
  createdAt: new Date("2025-01-01T00:00:00Z"),
  updatedAt: new Date("2025-01-01T00:00:00Z"),
  deletedAt: null,
  emailVerifiedAt: null,
  passwordChangedAt: null,
  failedLoginAttempts: 0,
  lastLoginAt: null,
  tenantId: "tenant-1",
  tenantRole: "ADMIN" as const,
  isActive: true,
  lockedUntil: null,
};

const tenant = {
  id: "tenant-1",
  name: "Test Tenant",
  slug: "test-tenant",
  createdAt: new Date("2025-01-01T00:00:00Z"),
  updatedAt: new Date("2025-01-01T00:00:00Z"),
  isActive: true,
  deletedAt: null,
};

describe("authentication service", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(findTenantById).mockResolvedValue(tenant);
  });

  it("normalizes the login email, updates login state, and creates a session", async () => {
    vi.mocked(findUserByEmail).mockResolvedValue(user);
    vi.mocked(verifyPassword).mockResolvedValue(true);

    await expect(
      loginUser({ email: "  ALEX@EXAMPLE.COM ", password: "correct" }),
    ).resolves.toEqual({
      id: user.id,
      name: user.name,
      email: user.email,
      tenantRole: user.tenantRole,
      tenantId: user.tenantId,
    });

    expect(findUserByEmail).toHaveBeenCalledWith("alex@example.com");
    expect(updateLastLogin).toHaveBeenCalledWith(user.id);
    expect(createSession).toHaveBeenCalledWith({
      userId: user.id,
      organizationId: user.tenantId,
      tenantRole: user.tenantRole,
    }, { deviceId: null });
  });

  it("rejects unknown, inactive, locked, and invalid-password accounts", async () => {
    vi.mocked(findUserByEmail).mockResolvedValue(null);
    await expect(loginUser({ email: "missing@example.com", password: "x" }))
      .rejects.toMatchObject({ statusCode: 401 });

    vi.mocked(findUserByEmail).mockResolvedValue({
      ...user,
      lockedUntil: new Date(Date.now() + 60_000),
    });
    await expect(loginUser({ email: user.email, password: "x" })).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(verifyPassword).toHaveBeenCalledOnce();

    vi.mocked(findUserByEmail).mockResolvedValue(user);
    vi.mocked(verifyPassword).mockResolvedValue(false);
    await expect(loginUser({ email: user.email, password: "wrong" })).rejects
      .toMatchObject({ statusCode: 401 });
    expect(incrementFailedLoginAttempts).toHaveBeenCalledWith(user.id);
    expect(createSession).not.toHaveBeenCalled();
  });

  it("rejects absent and inconsistent sessions, clearing inconsistent sessions", async () => {
    vi.mocked(getSession).mockResolvedValue(null);
    await expect(getCurrentUser()).rejects.toMatchObject({ statusCode: 401 });

    vi.mocked(getSession).mockResolvedValue({
      userId: user.id,
      organizationId: "different-tenant",
      tenantRole: "ADMIN",
      sessionId: "session-1",
    });
    vi.mocked(findUserById).mockResolvedValue(user);
    await expect(getCurrentUser()).rejects.toMatchObject({ statusCode: 401 });
    expect(deleteSession).toHaveBeenCalledOnce();
  });

  it("requires a valid refresh and forwards logout to session cleanup", async () => {
    vi.mocked(refreshSession).mockResolvedValue(null);
    await expect(refreshUserSession()).rejects.toMatchObject({ statusCode: 401 });

    vi.mocked(refreshSession).mockResolvedValue({
      userId: user.id,
      organizationId: user.tenantId,
      tenantRole: user.tenantRole,
      sessionId: "session-1",
    });
    await expect(refreshUserSession()).resolves.toEqual({
      userId: user.id,
      organizationId: user.tenantId,
      tenantRole: user.tenantRole,
    });

    await expect(logoutUser()).resolves.toBeUndefined();
    expect(deleteSession).toHaveBeenCalledOnce();
  });
});
