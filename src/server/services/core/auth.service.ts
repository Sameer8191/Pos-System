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
import type { ChangePasswordInput, ForgotPasswordInput, ResetPasswordInput } from "../../validators/core/auth.schema";

export type LoginInput = {
  email: string;
  password: string;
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
    await incrementFailedLoginAttempts(user.id);
    throw new AppError("Invalid email or password", 401);
  }

  await updateLastLogin(user.id);

  const payload: Omit<JWTPayload, "sessionId"> = {
    userId: user.id,
    organizationId: user.tenantId,
    tenantRole: user.tenantRole,
  };

  await createSession(payload, metadata);

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    tenantRole: user.tenantRole,
    tenantId: user.tenantId,
  };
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
