import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const JWT_SECRET = "test-only-secret-with-at-least-32-bytes-long";
const payload = {
  userId: "user-123",
  organizationId: "org-456",
  role: "ADMIN" as const,
  sessionId: "session-789",
};

describe("JWT utilities", () => {
  beforeEach(() => {
    vi.stubEnv("JWT_SECRET", JWT_SECRET);
    vi.stubEnv("ACCESS_TOKEN_EXPIRES_IN", "1h");
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("generates a token that verifies to its payload", async () => {
    const { generateAccessToken, verifyAccessToken } =
      await import("../../server/auth/jwt");

    const token = await generateAccessToken(payload);

    expect(await verifyAccessToken(token)).toEqual(payload);
  });

  it("accepts each supported role", async () => {
    const { generateAccessToken, verifyAccessToken } =
      await import("../../server/auth/jwt");

    for (const role of ["ADMIN", "MANAGER", "CASHIER"] as const) {
      const token = await generateAccessToken({ ...payload, role });
      await expect(verifyAccessToken(token)).resolves.toEqual({
        ...payload,
        role,
      });
    }
  });

  it("rejects a malformed token", async () => {
    const { verifyAccessToken } = await import("../../server/auth/jwt");

    await expect(verifyAccessToken("not-a-jwt")).rejects.toThrow();
  });

  it("rejects a token signed with a different secret", async () => {
    const { verifyAccessToken } = await import("../../server/auth/jwt");
    const token = await new SignJWT({
      ...payload,
      tokenType: "access",
    })
      .setProtectedHeader({ alg: "HS256" })
      .sign(new TextEncoder().encode("a-different-secret-that-is-also-long-enough"));

    await expect(verifyAccessToken(token)).rejects.toThrow();
  });

  it("rejects a token with an invalid role", async () => {
    const { verifyAccessToken } = await import("../../server/auth/jwt");
    const token = await new SignJWT({
      ...payload,
      role: "OWNER",
      tokenType: "access",
    })
      .setProtectedHeader({ alg: "HS256" })
      .sign(new TextEncoder().encode(JWT_SECRET));

    await expect(verifyAccessToken(token)).rejects.toThrow(
      "Invalid access token",
    );
  });

  it("rejects a token with blank required identifiers", async () => {
    const { verifyAccessToken } = await import("../../server/auth/jwt");
    const token = await new SignJWT({
      ...payload,
      userId: "  ",
      tokenType: "access",
    })
      .setProtectedHeader({ alg: "HS256" })
      .sign(new TextEncoder().encode(JWT_SECRET));

    await expect(verifyAccessToken(token)).rejects.toThrow(
      "Invalid access token",
    );
  });
});
