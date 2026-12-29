import type { TenantRole } from "../../auth/rbac";
import "server-only";

import AppError from "../../utils/error";
import { db } from "../../prisma/db";

import {
  createUser as createUserRecord,
  findUserByIdAndTenant,
  findUserByEmail,
  findUserByEmailIncludingDeleted,
  findUsersByTenantId,
  updateUserByTenant as updateUserRecord,
  softDeleteUser as softDeleteUserRecord,
  findUserStores,
  createUserStore,
  updateUserStoreRole,
  deleteUserStore,
} from "../../repositories/core/user.repo";

import { findStoresByTenantId } from "../../repositories/core/store.repo";

import { hashPassword } from "../../auth/password";

import type {
  CreateUserInput,
  UpdateUserInput,
  UpdateUserStoresInput,
} from "../../validators/core/user.schema";

import { getTenantById } from "../core/tenant.service";
import { withDbRetry } from "../../utils/db-retry";

// Remove password hash from responses
const sanitizeUser = <T extends { passwordHash: string | null }>(user: T) => {
  const { passwordHash, ...safeUser } = user;
  void passwordHash;
  return safeUser;
};

// Validate store ownership and active status
const validateStoreAssignments = async (
  tenantId: string,
  assignments: UpdateUserStoresInput["stores"],
  client: Pick<typeof db, "orm"> = db,
) => {
  const stores = await findStoresByTenantId(tenantId, client);

  const validStoreIds = new Set(stores.map((store) => store.id));

  if (assignments.some(({ storeId }) => !validStoreIds.has(storeId))) {
    throw new AppError(
      "One or more stores do not belong to this tenant or are inactive",
      400,
    );
  }
};

// Protect the last active OWNER
const ensureNotLastOwner = async (
  userId: string,
  tenantId: string,
  client: Pick<typeof db, "orm"> = db,
) => {
  const users = await findUsersByTenantId(tenantId, client);

  const activeOwners = users.filter(
    (user) => user.tenantRole === "OWNER" && user.isActive,
  );

  const targetIsActiveOwner = activeOwners.some((user) => user.id === userId);

  if (targetIsActiveOwner && activeOwners.length <= 1) {
    throw new AppError("Cannot remove or demote the last active OWNER", 409);
  }
};

// ADMINs have users:manage, so owner accounts need their own check.
const assertOwnerAccess = (actorRole: TenantRole, ...roles: (TenantRole | undefined)[]) => {
  if (actorRole !== "OWNER" && roles.includes("OWNER")) {
    throw new AppError("Only an OWNER can manage OWNER accounts", 403);
  }
};

// Create user and store assignments atomically
export const createUser = async (
  data: CreateUserInput,
  tenantId: string,
  actorRole: TenantRole,
) => {
  assertOwnerAccess(actorRole, data.tenantRole);
  await getTenantById(tenantId);

  const user = await withDbRetry(() => db.transaction(
    async (tx) => {
      const existingUser = await findUserByEmailIncludingDeleted(data.email, tx);
      assertOwnerAccess(actorRole, existingUser?.tenantRole, data.tenantRole);

      if (existingUser && !existingUser.deletedAt) {
        throw new AppError("Email already registered", 409);
      }

      await validateStoreAssignments(tenantId, data.stores, tx);

      const { stores: assignments, password, ...userData } = data;

      const passwordHash = await hashPassword(password);

      if (existingUser) {
        if (existingUser.tenantId !== tenantId) {
          throw new AppError("This email belongs to a deleted account in another tenant", 409);
        }
        const reactivated = await tx.orm.public.User.whereUnique({ id: existingUser.id }).update({
          name: userData.name,
          tenantRole: userData.tenantRole,
          passwordHash,
          passwordChangedAt: new Date(),
          failedLoginAttempts: 0,
          lockedUntil: null,
          isActive: true,
          deletedAt: null,
        });
        if (!reactivated) throw new AppError("Unable to reactivate user", 409);
        const oldAssignments = await findUserStores(existingUser.id, tenantId, tx);
        await tx.orm.public.Session.where({ userId: existingUser.id, tenantId, revokedAt: null }).update({ revokedAt: new Date() });
        for (const assignment of oldAssignments) {
          await deleteUserStore(existingUser.id, assignment.storeId, tenantId, tx);
        }
        for (const assignment of assignments) {
          await createUserStore({ userId: existingUser.id, tenantId, ...assignment }, tx);
        }
        return reactivated;
      }

      const createdUser = await createUserRecord(
        {
          ...userData,
          tenantId,
          passwordHash,
        },
        tx,
      );

      for (const assignment of assignments) {
        await createUserStore(
          {
            userId: createdUser.id,
            tenantId,
            ...assignment,
          },
          tx,
        );
      }

      return createdUser;
    },
    { isolationLevel: "Serializable" },
  ));

  return sanitizeUser(user);
};

// Get user by ID within tenant
export const getUserById = async (userId: string, tenantId: string) => {
  await getTenantById(tenantId);

  const user = await findUserByIdAndTenant(userId, tenantId);

  if (!user) {
    throw new AppError("User not found", 404);
  }

  return sanitizeUser(user);
};

// Get tenant users
export const getUsersByTenantId = async (tenantId: string) => {
  await getTenantById(tenantId);

  const users = await findUsersByTenantId(tenantId);

  return users.map(sanitizeUser);
};

// Update user
export const updateUser = async (
  userId: string,
  tenantId: string,
  data: UpdateUserInput,
  actorRole: TenantRole,
) => {
  await getTenantById(tenantId);

  const updatedUser = await withDbRetry(() => db.transaction(
    async (tx) => {
      const user = await findUserByIdAndTenant(userId, tenantId, tx);

      if (!user) {
        throw new AppError("User not found", 404);
      }

      assertOwnerAccess(actorRole, user.tenantRole, data.tenantRole);

      if (data.email && data.email !== user.email) {
        const existingUser = await findUserByEmail(data.email, tx);

        if (existingUser) {
          throw new AppError("Email already registered", 409);
        }
      }

      if (
        user.tenantRole === "OWNER" &&
        ((data.tenantRole !== undefined && data.tenantRole !== "OWNER") || data.isActive === false)
      ) {
        await ensureNotLastOwner(userId, tenantId, tx);
      }

      const updated = await updateUserRecord(userId, tenantId, data, tx);

      if (!updated) {
        throw new AppError("User not found", 404);
      }

      if (data.isActive === false && user.isActive) {
        await tx.orm.public.Session.where({ userId, tenantId, revokedAt: null }).update({ revokedAt: new Date() });
      }

      return updated;
    },
    { isolationLevel: "Serializable" },
  ));

  return sanitizeUser(updatedUser);
};

// Soft-delete user
export const deleteUser = async (
  userId: string,
  tenantId: string,
  actorRole: TenantRole,
) => {
  await getTenantById(tenantId);

  await withDbRetry(() => db.transaction(
    async (tx) => {
      const user = await findUserByIdAndTenant(userId, tenantId, tx);

      if (!user) {
        throw new AppError("User not found", 404);
      }

      assertOwnerAccess(actorRole, user.tenantRole);

      if (user.tenantRole === "OWNER" && user.isActive) {
        await ensureNotLastOwner(userId, tenantId, tx);
      }

      const deletedUser = await softDeleteUserRecord(userId, tenantId, tx);

      if (!deletedUser) {
        throw new AppError("Unable to delete user", 400);
      }
      await tx.orm.public.Session.where({ userId, tenantId, revokedAt: null }).update({ revokedAt: new Date() });
    },
    { isolationLevel: "Serializable" },
  ));

  return {
    message: "User deleted successfully",
  };
};

// Get user store assignments
export const getUserStores = async (userId: string, tenantId: string) => {
  await getUserById(userId, tenantId);

  return findUserStores(userId, tenantId);
};

// Update user store assignments atomically
export const updateUserStores = async (
  userId: string,
  tenantId: string,
  data: UpdateUserStoresInput,
) => {
  await getTenantById(tenantId);

  return withDbRetry(() => db.transaction(
    async (tx) => {
      const user = await findUserByIdAndTenant(userId, tenantId, tx);

      if (!user) {
        throw new AppError("User not found", 404);
      }

      await validateStoreAssignments(tenantId, data.stores, tx);

      const currentAssignments = await findUserStores(userId, tenantId, tx);

      const currentByStoreId = new Map(
        currentAssignments.map((assignment) => [
          assignment.storeId,
          assignment,
        ]),
      );

      const requestedByStoreId = new Map(
        data.stores.map((assignment) => [assignment.storeId, assignment]),
      );

      // Remove deleted assignments and update changed roles
      for (const [storeId, assignment] of currentByStoreId) {
        const requested = requestedByStoreId.get(storeId);

        if (!requested) {
          await deleteUserStore(userId, storeId, tenantId, tx);
        } else if (requested.role !== assignment.role) {
          await updateUserStoreRole(
            userId,
            storeId,
            tenantId,
            requested.role,
            tx,
          );
        }
      }

      // Create new assignments
      for (const [storeId, assignment] of requestedByStoreId) {
        if (!currentByStoreId.has(storeId)) {
          await createUserStore(
            {
              userId,
              tenantId,
              ...assignment,
            },
            tx,
          );
        }
      }

      return findUserStores(userId, tenantId, tx);
    },
    { isolationLevel: "Serializable" },
  ));
};
