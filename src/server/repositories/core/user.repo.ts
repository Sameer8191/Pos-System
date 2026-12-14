
import "server-only";

import { db, type DbClient } from "../../prisma/db";

import type { StoreRole } from "../../auth/rbac";

import type {
  CreateUserInput,
  UpdateUserInput,
} from "../../validators/core/user.schema";

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MINUTES = 15;

type UpdateUserData = UpdateUserInput & {
  isActive?: boolean;
  emailVerifiedAt?: Date | null;
  passwordHash?: string;
};

// Find user by ID
export const findUserById = async (id: string) => {
  return db.orm.public.User.where({
    id,
    deletedAt: null,
  }).first();
};

// Find user by email
export const findUserByEmail = async (
  email: string,
  client: DbClient = db,
) => {
  return client.orm.public.User.where({
    email,
    deletedAt: null,
  }).first();
};

// Find users belonging to a tenant
export const findUsersByTenantId = async (
  tenantId: string,
  client: DbClient = db,
) => {
  return client.orm.public.User.where({
    tenantId,
    deletedAt: null,
  }).all();
};

// Find user by ID within tenant
export const findUserByIdAndTenant = async (
  id: string,
  tenantId: string,
  client: DbClient = db,
) => {
  return client.orm.public.User.where({
    id,
    tenantId,
    deletedAt: null,
  }).first();
};

// Create user
export const createUser = async (
  data: Omit<CreateUserInput, "stores" | "password"> & {
    passwordHash: string;
    tenantId: string;
  },
  client: DbClient = db,
) => {
  return client.orm.public.User.create({
    ...data,
    isActive: true,
    failedLoginAttempts: 0,
  });
};

// Update user by ID (trusted internal operations)
export const updateUser = async (
  id: string,
  data: UpdateUserData,
) => {
  return db.orm.public.User.where({
    id,
    deletedAt: null,
  }).update(data);
};

// Update user within tenant
export const updateUserByTenant = async (
  id: string,
  tenantId: string,
  data: UpdateUserData,
  client: DbClient = db,
) => {
  return client.orm.public.User.where({
    id,
    tenantId,
    deletedAt: null,
  }).update(data);
};

// Soft-delete user within tenant
export const softDeleteUser = async (
  id: string,
  tenantId: string,
  client: DbClient = db,
) => {
  return client.orm.public.User.where({
    id,
    tenantId,
    deletedAt: null,
  }).update({
    isActive: false,
    deletedAt: new Date(),
  });
};

// Update last login
export const updateLastLogin = async (id: string) => {
  return db.orm.public.User.where({
    id,
    deletedAt: null,
  }).update({
    lastLoginAt: new Date(),
    failedLoginAttempts: 0,
    lockedUntil: null,
  });
};

// Increment failed login attempts
export const incrementFailedLoginAttempts = async (id: string) => {
  const query = db.sql.public.User.update((f, fns) => ({
    failedLoginAttempts: fns.raw`
      ${f.failedLoginAttempts} + 1
    `.returns("pg/int4@1"),

    lockedUntil: fns.raw`
      CASE
        WHEN ${f.failedLoginAttempts} + 1 >= ${MAX_FAILED_LOGIN_ATTEMPTS}
        THEN CURRENT_TIMESTAMP + make_interval(mins => ${LOCK_DURATION_MINUTES})
        ELSE ${f.lockedUntil}
      END
    `.returns("pg/timestamptz-date@1"),
  }))
    .where((f, fns) => fns.eq(f.id, id))
    .returning("id", "failedLoginAttempts", "lockedUntil")
    .build();

  const [user] = await db.query(query);

  return user ?? null;
};

// User stores

// Find user store assignments
export const findUserStores = async (
  userId: string,
  tenantId: string,
  client: DbClient = db,
) => {
  return client.orm.public.UserStore.where({
    userId,
    tenantId,
  }).all();
};

// Create store assignment
export const createUserStore = async (
  data: {
    userId: string;
    storeId: string;
    tenantId: string;
    role: StoreRole;
  },
  client: DbClient = db,
) => {
  return client.orm.public.UserStore.create(data);
};

// Update store role
export const updateUserStoreRole = async (
  userId: string,
  storeId: string,
  tenantId: string,
  role: StoreRole,
  client: DbClient = db,
) => {
  return client.orm.public.UserStore.where({
    userId,
    storeId,
    tenantId,
  }).update({
    role,
  });
};

// Delete store assignment
export const deleteUserStore = async (
  userId: string,
  storeId: string,
  tenantId: string,
  client: DbClient = db,
) => {
  return client.orm.public.UserStore.where({
    userId,
    storeId,
    tenantId,
  }).delete();
};
