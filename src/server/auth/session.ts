import "server-only";

import { cookies } from "next/headers";
import { db } from "../prisma/db";
import {
  generateAccessToken,
  generateRefreshToken,
  hashRefreshToken,
  verifyAccessToken,
  getAccessTokenMaxAge,
} from "./jwt";
import type { JWTPayload } from "./jwt";
import { findUserById } from "../repositories/core/user.repo";
import { findTenantById } from "../repositories/core/tenant.repo";
import { logger } from "../utils/logger";

const ACCESS_COOKIE_NAME = "access_token";
const REFRESH_COOKIE_NAME = "refresh_token";

const REFRESH_TOKEN_MAX_AGE = 7 * 24 * 60 * 60;
const SESSION_ABSOLUTE_MAX_AGE = 30 * 24 * 60 * 60;
const PIN_SESSION_MAX_AGE = 8 * 60 * 60;

export const createSession = async (
  payload: Omit<JWTPayload, "sessionId">,
  metadata: { ipAddress?: string | null; userAgent?: string | null; deviceId?: string | null; type?: "PASSWORD" | "PIN"; storeId?: string | null; maxAgeSeconds?: number } = {},
): Promise<void> => {
  const refreshToken = generateRefreshToken();
  const tokenHash = hashRefreshToken(refreshToken);

  const expiresAt = new Date(Date.now() + (metadata.maxAgeSeconds ?? REFRESH_TOKEN_MAX_AGE) * 1000);

  const session = await db.orm.public.Session.create({
    tokenHash,
    expiresAt,
    tenantId: payload.organizationId,
    userId: payload.userId,
    deviceId: metadata.deviceId ?? null,
    type: metadata.type ?? "PASSWORD",
    storeId: metadata.storeId ?? null,
    ipAddress: metadata.ipAddress ?? null,
    userAgent: metadata.userAgent?.slice(0, 512) ?? null,
  });

  void cleanupExpiredSessions().catch((error) => {
    logger.error({ err: error }, "Failed to clean up expired sessions");
  });

  const accessToken = await generateAccessToken({
    ...payload,
    sessionId: session.id,
    sessionType: session.type,
    storeId: session.storeId,
  });

  const cookieStore = await cookies();

  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  };

  cookieStore.set(ACCESS_COOKIE_NAME, accessToken, {
    ...cookieOptions,
    maxAge: getAccessTokenMaxAge(),
  });

  cookieStore.set(REFRESH_COOKIE_NAME, refreshToken, {
    ...cookieOptions,
    maxAge: REFRESH_TOKEN_MAX_AGE,
  });
};

export const getSession = async (): Promise<JWTPayload | null> => {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(ACCESS_COOKIE_NAME);

  if (!accessToken?.value) {
    return null;
  }

  let payload: JWTPayload;
  try {
    payload = await verifyAccessToken(accessToken.value);
  } catch {
    return null;
  }

  const session = await db.orm.public.Session.whereUnique({
    id: payload.sessionId,
  }).first();
  if (!session || session.revokedAt) return null;
  if (
    session.userId !== payload.userId ||
    session.tenantId !== payload.organizationId ||
    session.expiresAt <= new Date() ||
    session.createdAt.getTime() + (session.type === "PIN" ? PIN_SESSION_MAX_AGE : SESSION_ABSOLUTE_MAX_AGE) * 1000 <= Date.now()
  ) {
    await db.orm.public.Session.whereUnique({ id: session.id }).delete();
    return null;
  }

  // Device-backed sessions are checked on every request so approval changes
  // and revocation take effect immediately for both access and refresh tokens.
  if (session.deviceId) {
    const device = await db.orm.public.Device.whereUnique({ id: session.deviceId }).first();
    if (!device || device.status !== "ACTIVE" || device.revokedAt || device.tenantId !== session.tenantId) {
      await db.orm.public.Session.whereUnique({ id: session.id }).update({ revokedAt: new Date() });
      return null;
    }
    await db.orm.public.Device.whereUnique({ id: device.id }).update({ lastSeenAt: new Date() });
  }
  if (session.type === "PIN") {
    if (!session.storeId || !session.deviceId) {
      await db.orm.public.Session.whereUnique({ id: session.id }).update({ revokedAt: new Date() });
      return null;
    }
    const assignment = await db.orm.public.UserStore.where({ userId: session.userId, tenantId: session.tenantId, storeId: session.storeId }).first();
    if (!assignment || !assignment.pinHash) {
      await db.orm.public.Session.whereUnique({ id: session.id }).update({ revokedAt: new Date() });
      return null;
    }
  }

  await db.orm.public.Session.whereUnique({ id: session.id }).update({
    lastUsedAt: new Date(),
  });

  const user = await findUserById(payload.userId);
  if (!user || !user.isActive || user.tenantId !== payload.organizationId) {
    await db.orm.public.Session.whereUnique({ id: session.id }).delete();
    return null;
  }
  return {
    ...payload,
    tenantRole: session.type === "PIN" ? "MEMBER" : user.tenantRole,
    organizationId: user.tenantId,
    sessionType: session.type,
    storeId: session.storeId,
  };
};

export const deleteSession = async (): Promise<void> => {
  const cookieStore = await cookies();

  const refreshToken = cookieStore.get(REFRESH_COOKIE_NAME)?.value;
  const accessToken = cookieStore.get(ACCESS_COOKIE_NAME)?.value;

  try {
    const sessionIds = new Set<string>();

    if (accessToken) {
      try {
        const payload = await verifyAccessToken(accessToken);

        const session = await db.orm.public.Session.whereUnique({
          id: payload.sessionId,
        }).first();

        if (session) {
          sessionIds.add(session.id);
        }
      } catch {
        // Access token may be expired or invalid.
      }
    }

    if (refreshToken) {
      const tokenHash = hashRefreshToken(refreshToken);

      const session = await db.orm.public.Session.whereUnique({
        tokenHash,
      }).first();

      if (session) {
        sessionIds.add(session.id);
      }
    }

    for (const sessionId of sessionIds) {
      await db.orm.public.Session.whereUnique({ id: sessionId }).delete();
    }
  } finally {
    cookieStore.delete(ACCESS_COOKIE_NAME);
    cookieStore.delete(REFRESH_COOKIE_NAME);
  }
};

export const refreshSession = async (): Promise<JWTPayload | null> => {
  const cookieStore = await cookies();
  const refreshCookie = cookieStore.get(REFRESH_COOKIE_NAME);

  if (!refreshCookie?.value) {
    return null;
  }

  const oldTokenHash = hashRefreshToken(refreshCookie.value);

  const session = await db.orm.public.Session.whereUnique({
    tokenHash: oldTokenHash,
  }).first();

  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    void cleanupExpiredSessions().catch((error) => {
      logger.error({ err: error }, "Failed to clean up expired sessions");
    });
    cookieStore.delete(ACCESS_COOKIE_NAME);
    cookieStore.delete(REFRESH_COOKIE_NAME);
    return null;
  }

  if (session.deviceId) {
    const device = await db.orm.public.Device.whereUnique({ id: session.deviceId }).first();
    if (!device || device.status !== "ACTIVE" || device.revokedAt || device.tenantId !== session.tenantId) {
      await db.orm.public.Session.whereUnique({ id: session.id }).update({ revokedAt: new Date() });
      cookieStore.delete(ACCESS_COOKIE_NAME);
      cookieStore.delete(REFRESH_COOKIE_NAME);
      return null;
    }
  }
  if (session.type === "PIN") {
    const assignment = session.storeId ? await db.orm.public.UserStore.where({ userId: session.userId, tenantId: session.tenantId, storeId: session.storeId }).first() : null;
    if (!session.storeId || !session.deviceId || !assignment?.pinHash) {
      await db.orm.public.Session.whereUnique({ id: session.id }).update({ revokedAt: new Date() });
      cookieStore.delete(ACCESS_COOKIE_NAME);
      cookieStore.delete(REFRESH_COOKIE_NAME);
      return null;
    }
  }

  const absoluteExpiresAt = new Date(
    session.createdAt.getTime() + (session.type === "PIN" ? PIN_SESSION_MAX_AGE : SESSION_ABSOLUTE_MAX_AGE) * 1000,
  );
  if (absoluteExpiresAt <= new Date()) {
    await db.orm.public.Session.whereUnique({ id: session.id }).delete();
    cookieStore.delete(ACCESS_COOKIE_NAME);
    cookieStore.delete(REFRESH_COOKIE_NAME);
    return null;
  }

  const user = await findUserById(session.userId);

  if (
    !user ||
    !user.isActive ||
    session.tenantId !== user.tenantId
  ) {
    await db.orm.public.Session.whereUnique({
      tokenHash: oldTokenHash,
    }).delete();

    cookieStore.delete(ACCESS_COOKIE_NAME);
    cookieStore.delete(REFRESH_COOKIE_NAME);
    return null;
  }
  const tenant = await findTenantById(user.tenantId);
  if (!tenant || !tenant.isActive || tenant.deletedAt) {
    await db.orm.public.Session.whereUnique({
      tokenHash: oldTokenHash,
    }).delete();

    cookieStore.delete(ACCESS_COOKIE_NAME);
    cookieStore.delete(REFRESH_COOKIE_NAME);
    return null;
  }

  const payload: JWTPayload = {
    userId: user.id,
    organizationId: user.tenantId,
    tenantRole: session.type === "PIN" ? "MEMBER" : user.tenantRole,
    sessionId: session.id,
    sessionType: session.type,
    storeId: session.storeId,
  };

  const newAccessToken = await generateAccessToken(payload);
  const newRefreshToken = generateRefreshToken();
  const newTokenHash = hashRefreshToken(newRefreshToken);

  const expiresAt = new Date(Date.now() + (session.type === "PIN" ? PIN_SESSION_MAX_AGE : REFRESH_TOKEN_MAX_AGE) * 1000);

  try {
    const updatedSession = await db.orm.public.Session.whereUnique({
      tokenHash: oldTokenHash,
    }).update({
      tokenHash: newTokenHash,
      expiresAt,
    });

    if (!updatedSession) {
      cookieStore.delete(ACCESS_COOKIE_NAME);
      cookieStore.delete(REFRESH_COOKIE_NAME);
      return null;
    }
  } catch (error) {
    logger.error({ err: error }, "Failed to rotate refresh session");
    cookieStore.delete(ACCESS_COOKIE_NAME);
    cookieStore.delete(REFRESH_COOKIE_NAME);
    return null;
  }

  const cookieOptions = {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
  };

  cookieStore.set(ACCESS_COOKIE_NAME, newAccessToken, {
    ...cookieOptions,
    maxAge: getAccessTokenMaxAge(),
  });

  cookieStore.set(REFRESH_COOKIE_NAME, newRefreshToken, {
    ...cookieOptions,
    maxAge: REFRESH_TOKEN_MAX_AGE,
  });

  return payload;
};

/** Remove expired database sessions. Call from a scheduled task or opportunistically. */
export const cleanupExpiredSessions = async (): Promise<void> => {
  const query = db.sql.public.Session.delete()
    .where((f, fns) => fns.lt(f.expiresAt, new Date()))
    .build();
  await db.query(query);
};
