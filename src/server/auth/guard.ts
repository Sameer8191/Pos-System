import "server-only";

import { getSession } from "./session";
import { hasTenantPermission, hasAnyTenantPermission } from "./rbac";
import type { Permission, TenantRole } from "./rbac";
import AppError from "../utils/error";
import type { JWTPayload } from "./jwt";

export const requireAuth = async (): Promise<JWTPayload> => {
  const session = await getSession();
  if (!session) {
    throw new AppError("Authentication required", 401);
  }
  return session;
};

export const requireRole = async (
  allowedRoles: readonly TenantRole[],
): Promise<JWTPayload> => {
  const session = await requireAuth();

  if (!allowedRoles.includes(session.tenantRole)) {
    throw new AppError("Insufficient permissions", 403);
  }

  return session;
};

export const requirePermission = async (
  permission: Permission,
): Promise<JWTPayload> => {
  const session = await requireAuth();

  if (!hasTenantPermission(session.tenantRole, permission)) {
    throw new AppError("Insufficient permissions", 403);
  }

  return session;
};

export const requireAnyPermission = async (
  permissions: readonly Permission[],
): Promise<JWTPayload> => {
  const session = await requireAuth();

  if (!hasAnyTenantPermission(session.tenantRole, permissions)) {
    throw new AppError("Insufficient permissions", 403);
  }

  return session;
};
