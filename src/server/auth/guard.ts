import "server-only";

import { getSession } from "./session";
import { hasTenantPermission, hasAnyTenantPermission } from "./rbac";
import type { Permission, TenantRole } from "./rbac";
import AppError from "../utils/error";
import type { JWTPayload } from "./jwt";
import { db } from "../prisma/db";
import { hasStorePermission } from "./rbac";

export const requireAuth = async (): Promise<JWTPayload> => {
  const session = await getSession();
  if (!session) {
    throw new AppError("Authentication required", 401);
  }
  const tenant = await db.orm.public.Tenant.whereUnique({
    id: session.organizationId,
  }).first();
  if (!tenant || !tenant.isActive || tenant.deletedAt) {
    throw new AppError("Tenant not found or inactive", 403);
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

/** Authorize a tenant administrator or an assigned user for one active store. */
export const requireStorePermission = async (
  storeId: string,
  permission: Permission,
): Promise<JWTPayload> => {
  const session = await requireAuth();
  if (session.sessionType === "PIN" && session.storeId !== storeId) {
    throw new AppError("PIN session is limited to its assigned store", 403);
  }
  const store = await db.orm.public.Store.where({
    id: storeId,
    tenantId: session.organizationId,
    isActive: true,
    deletedAt: null,
  }).first();
  if (!store) throw new AppError("Store not found", 404);

  if (session.tenantRole === "OWNER" || session.tenantRole === "ADMIN") {
    return session;
  }

  const assignment = await db.orm.public.UserStore.where({
    userId: session.userId,
    tenantId: session.organizationId,
    storeId,
  }).first();
  if (!assignment || !hasStorePermission(assignment.role, permission)) {
    throw new AppError("Insufficient permissions", 403);
  }
  return session;
};

/** Authorize an assigned user when a read endpoint spans store-independent tenant data. */
export const requireAnyStorePermission = async (permission: Permission): Promise<JWTPayload> => {
  const session = await requireAuth();
  if (session.tenantRole === "OWNER" || session.tenantRole === "ADMIN") return session;
  const assignments = await db.orm.public.UserStore.where({
    userId: session.userId,
    tenantId: session.organizationId,
    ...(session.sessionType === "PIN" && session.storeId ? { storeId: session.storeId } : {}),
  }).all();
  const eligibleStoreIds = assignments.filter((assignment) => hasStorePermission(assignment.role, permission)).map((assignment) => assignment.storeId);
  if (eligibleStoreIds.length === 0) throw new AppError("Insufficient permissions", 403);
  const activeStore = await db.orm.public.Store.where({ tenantId: session.organizationId, isActive: true, deletedAt: null })
    .where((store) => store.id.in(eligibleStoreIds)).first();
  if (!activeStore) throw new AppError("Insufficient permissions", 403);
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
