import "server-only";

import { SignJWT, jwtVerify } from "jose";
import { VALID_ROLES } from "./rbac";
import type { Role } from "./rbac";
import { createHash, randomBytes } from "node:crypto";

let cachedSecretKey: Uint8Array | null = null;

const getSecretKey = (): Uint8Array => {
  if (cachedSecretKey) return cachedSecretKey;

  const secret = process.env.JWT_SECRET;

  if (!secret) {
    throw new Error("JWT_SECRET is not defined");
  }

  const encoded = new TextEncoder().encode(secret);

  if (encoded.length < 32) {
    throw new Error("JWT_SECRET must be at least 32 bytes");
  }

  cachedSecretKey = encoded;
  return cachedSecretKey;
};

export type JWTPayload = {
  userId: string;
  organizationId: string;
  role: Role;
  sessionId: string;
};

const ACCESS_TOKEN_EXPIRES_IN = process.env.ACCESS_TOKEN_EXPIRES_IN || "15m";

const parseDurationSeconds = (value: string, fallbackSeconds: number): number => {
  const match = /^(\d+)([smhd])$/.exec(value.trim());
  if (!match) return fallbackSeconds;

  const amount = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 60 * 60,
    d: 24 * 60 * 60,
  };
  return amount * multipliers[unit];
};

export const getAccessTokenMaxAge = (): number =>
  parseDurationSeconds(ACCESS_TOKEN_EXPIRES_IN, 15 * 60);

export const generateAccessToken = async (
  payload: JWTPayload,
): Promise<string> => {
  return new SignJWT({
    ...payload,
    tokenType: "access",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_EXPIRES_IN)
    .sign(getSecretKey());
};

const isValidRole = (value: unknown): value is Role => {
  return (
    typeof value === "string" &&
    (VALID_ROLES as readonly string[]).includes(value)
  );
};

export const verifyAccessToken = async (token: string): Promise<JWTPayload> => {
  const { payload } = await jwtVerify(token, getSecretKey(), {
    algorithms: ["HS256"],
  });

  if (
    payload.tokenType !== "access" ||
    typeof payload.userId !== "string" ||
    payload.userId.trim().length === 0 ||
    typeof payload.organizationId !== "string" ||
    payload.organizationId.trim().length === 0 ||
    typeof payload.sessionId !== "string" ||
    payload.sessionId.trim().length === 0 ||
    !isValidRole(payload.role)
  ) {
    throw new Error("Invalid access token");
  }

  return {
    userId: payload.userId,
    organizationId: payload.organizationId,
    role: payload.role,
    sessionId: payload.sessionId,
  };
};


export const generateRefreshToken = (): string => {
  return randomBytes(32).toString("hex");
};

export const hashRefreshToken = (token: string): string => {
  return createHash("sha256").update(token).digest("hex");
};

