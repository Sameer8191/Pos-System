import "server-only";

import AppError from "../../utils/error";
import {
  createSession,
  deleteSession,
  getSession,
  refreshSession,
} from "../../auth/session";
import {
  findUserByEmail,
  findUserById,
  incrementFailedLoginAttempts,
  updateLastLogin,
} from "../../repositories/core/user.repo";
import { findTenantById } from "../../repositories/core/tenant.repo";
import type { JWTPayload } from "../../auth/jwt";
import { hashPassword, verifyPassword } from "../../auth/password";
import { createHash, randomBytes } from "node:crypto";
import { db } from "../../prisma/db";
import { sendTransactionalEmail } from "../../integrations/notifications/email.service";
import { logger } from "../../utils/logger";
import { failedLoginRateLimiting } from "../../middleware/rate-limit";
import { withDbRetry } from "../../utils/db-retry";
import type { ChangePasswordInput, ForgotPasswordInput, PinLoginInput, PinSetupInput, ResetPasswordInput } from "../../validators/core/auth.schema";

export type LoginInput = {
  email: string;
  password: string;
  deviceId?: string;
};

export const loginUser = async (
  data: LoginInput,
  metadata: { ipAddress?: string | null; userAgent?: string | null } = {},
) => {
  const email = data.email.trim().toLowerCase();

  const user = await findUserByEmail(email);

  if (!user || !user.isActive) {
    throw new AppError("Invalid email or password", 401);
  }
  const tenant = await findTenantById(user.tenantId);
  if (!tenant || !tenant.isActive || tenant.deletedAt) {
    throw new AppError("Invalid email or password", 401);
  }

  let isPasswordValid = false;

  try {
    if (!user.passwordHash) {
      throw new Error("User has no password credential");
    }
    isPasswordValid = await verifyPassword(data.password, user.passwordHash);
  } catch {
    throw new AppError("Invalid email or password", 401);
  }

  if (!isPasswordValid) {
    const accountRateLimited = await failedLoginRateLimiting(email);
    await incrementFailedLoginAttempts(user.id);
    if (accountRateLimited) throw new AppError("Too many login attempts", 429);
    throw new AppError("Invalid email or password", 401);
  }

  await updateLastLogin(user.id);

  let deviceId: string | null = null;
  if (data.deviceId) {
    const device = await db.orm.public.Device.where({ deviceId: data.deviceId, tenantId: user.tenantId }).first();
    if (!device || device.status !== "ACTIVE" || device.revokedAt) {
      throw new AppError("Device is not approved or has been revoked", 403);
    }
    deviceId = device.id;
  }

  const payload: Omit<JWTPayload, "sessionId"> = {
    userId: user.id,
    organizationId: user.tenantId,
    tenantRole: user.tenantRole,
  };

  await createSession(payload, { ...metadata, deviceId });

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    tenantRole: user.tenantRole,
    tenantId: user.tenantId,
  };
};

const PIN_MAX_FAILURES = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;
const PIN_SESSION_SECONDS = 8 * 60 * 60;

export const loginWithPin = async (input: PinLoginInput, metadata: { ipAddress?: string | null; userAgent?: string | null } = {}) => {
  const now = new Date();
  const device = await db.orm.public.Device.where({ deviceId: input.deviceId, storeId: input.storeId, status: "ACTIVE", revokedAt: null }).first();
  const user = await findUserById(input.userId);
  const tenant = user ? await findTenantById(user.tenantId) : null;
  const assignment = user ? await db.orm.public.UserStore.where({ userId: user.id, tenantId: user.tenantId, storeId: input.storeId }).first() : null;
  if (!device || !device.terminalId || !user?.isActive || !tenant?.isActive || tenant.deletedAt || !assignment?.pinHash) {
    throw new AppError("Invalid cashier credentials or device", 401);
  }
  const store = await db.orm.public.Store.where({ id: input.storeId, tenantId: user.tenantId, isActive: true, deletedAt: null }).first();
  if (!store) throw new AppError("Invalid cashier credentials or device", 401);
  const terminal = await db.orm.public.Terminal.where({ id: device.terminalId, storeId: input.storeId, isActive: true, deletedAt: null }).first();
  if (!terminal) throw new AppError("Invalid cashier credentials or device", 401);
  if (assignment.pinLockedUntil && assignment.pinLockedUntil > now) {
    throw new AppError("PIN is temporarily locked. Try again later.", 429);
  }
  const valid = await verifyPassword(input.pin, assignment.pinHash);
  if (!valid) {
    const locked = await withDbRetry(() => db.transaction(async (tx) => {
      const current = await tx.orm.public.UserStore.whereUnique({ id: assignment.id }).forUpdate().first();
      if (!current || current.pinHash !== assignment.pinHash) return false;
      const attemptAt = new Date();
      if (current.pinLockedUntil && current.pinLockedUntil > attemptAt) return true;
      const attempts = current.pinLockedUntil && current.pinLockedUntil <= attemptAt
        ? 1
        : current.failedPinAttempts + 1;
      await tx.orm.public.UserStore.whereUnique({ id: assignment.id }).update({
        failedPinAttempts: attempts,
        pinLockedUntil: attempts >= PIN_MAX_FAILURES ? new Date(attemptAt.getTime() + PIN_LOCK_MS) : null,
      });
      return attempts >= PIN_MAX_FAILURES;
    }, { isolationLevel: "Serializable" }));
    if (locked) throw new AppError("PIN is temporarily locked. Try again later.", 429);
    throw new AppError("Invalid cashier credentials or device", 401);
  }
  await db.orm.public.UserStore.whereUnique({ id: assignment.id }).update({ failedPinAttempts: 0, pinLockedUntil: null });
  await createSession({ userId: user.id, organizationId: user.tenantId, tenantRole: "MEMBER" }, {
    ...metadata,
    deviceId: device.id,
    type: "PIN",
    storeId: input.storeId,
    maxAgeSeconds: PIN_SESSION_SECONDS,
  });
  return { id: user.id, name: user.name, storeId: input.storeId, role: assignment.role };
};

export const setCashierPin = async (userId: string, storeId: string, tenantId: string, input: PinSetupInput) => {
  if (input.storeId !== storeId) throw new AppError("Store mismatch", 403);
  const user = await findUserById(userId);
  if (!user?.isActive || user.tenantId !== tenantId || !user.passwordHash || !(await verifyPassword(input.password, user.passwordHash))) {
    throw new AppError("Password is incorrect", 401);
  }
  const assignment = await db.orm.public.UserStore.where({ userId, tenantId, storeId }).first();
  if (!assignment) throw new AppError("Store assignment not found", 404);
  const changedAt = new Date();
  const pinHash = await hashPassword(input.pin);
  await db.transaction(async (tx) => {
    await tx.orm.public.UserStore.whereUnique({ id: assignment.id }).update({ pinHash, pinChangedAt: changedAt, failedPinAttempts: 0, pinLockedUntil: null });
    await tx.orm.public.Session.where({ userId, tenantId, storeId, type: "PIN", revokedAt: null }).update({ revokedAt: changedAt });
  });
};

export const refreshUserSession = async () => {
  const session = await refreshSession();

  if (!session) {
    throw new AppError("Invalid or expired refresh token", 401);
  }

  return {
    userId: session.userId,
    organizationId: session.organizationId,
    tenantRole: session.tenantRole,
  };
};

export const logoutUser = async (): Promise<void> => {
  await deleteSession();
};

export const getCurrentUser = async () => {
  const session = await getSession();

  if (!session) {
    throw new AppError("Authentication required", 401);
  }

  const user = await findUserById(session.userId);

  if (!user || !user.isActive || user.tenantId !== session.organizationId) {
    await deleteSession();
    throw new AppError("Authentication required", 401);
  }
  const tenant = await findTenantById(user.tenantId);
  if (!tenant || !tenant.isActive || tenant.deletedAt) {
    await deleteSession();
    throw new AppError("Authentication required", 401);
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    tenantRole: user.tenantRole,
    tenantId: user.tenantId,
  };
};

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;
const hashResetToken = (token: string) => createHash("sha256").update(token).digest("hex");

export const changeUserPassword = async (userId: string, input: ChangePasswordInput) => {
  const user = await findUserById(userId);
  if (!user?.passwordHash || !(await verifyPassword(input.currentPassword, user.passwordHash))) {
    throw new AppError("Current password is incorrect", 400);
  }
  await db.transaction(async (tx) => {
    await tx.orm.public.User.whereUnique({ id: userId }).update({
      passwordHash: await hashPassword(input.newPassword),
      passwordChangedAt: new Date(),
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
    await tx.orm.public.Session.where({ userId }).delete();
  });
  await deleteSession();
};

export const requestPasswordReset = async ({ email }: ForgotPasswordInput) => {
  const user = await findUserByEmail(email.trim().toLowerCase());
  if (!user || !user.isActive || !user.passwordHash) return;

  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashResetToken(token);
  const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
  const baseUrl = process.env.APP_URL?.trim();
  if (!baseUrl) throw new Error("APP_URL is not configured");
  const resetUrl = new URL("/reset-password", baseUrl);
  resetUrl.searchParams.set("token", token);
  await db.orm.public.VerificationToken.create({
    tokenHash,
    purpose: "PASSWORD_RESET",
    expiresAt,
    userId: user.id,
  });
  try {
    await sendTransactionalEmail({
      to: user.email,
      subject: "Reset your password",
      text: `Use this link within 30 minutes to reset your password: ${resetUrl.toString()}\nIf you did not request this, ignore this email.`,
    });
  } catch (error) {
    await db.orm.public.VerificationToken.where({ tokenHash }).delete();
    logger.error({ err: error }, "Password reset email could not be delivered");
  }
};

export const resetUserPassword = async (input: ResetPasswordInput) => {
  const tokenHash = hashResetToken(input.token);
  const verification = await db.orm.public.VerificationToken.where({
    tokenHash,
    purpose: "PASSWORD_RESET",
    usedAt: null,
  }).first();
  if (!verification || verification.expiresAt <= new Date()) {
    throw new AppError("Invalid or expired reset token", 400);
  }
  const user = await findUserById(verification.userId);
  if (!user?.isActive) throw new AppError("Invalid or expired reset token", 400);
  const changedAt = new Date();
  await db.transaction(async (tx) => {
    const consumed = await tx.orm.public.VerificationToken.where({
      id: verification.id,
      usedAt: null,
    }).update({ usedAt: changedAt });
    if (!consumed) throw new AppError("Invalid or expired reset token", 400);
    await tx.orm.public.User.whereUnique({ id: user.id }).update({
      passwordHash: await hashPassword(input.password),
      passwordChangedAt: changedAt,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
    await tx.orm.public.Session.where({ userId: user.id }).delete();
  });
};
