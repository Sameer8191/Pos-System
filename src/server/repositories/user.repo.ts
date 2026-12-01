import "server-only";

import { db } from "../prisma/db";
import type { TenantRole } from "../auth/rbac";

const MAX_FAILED_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MINUTES = 15;

export const findUserById = async (id: string) => {
  return db.orm.public.User.whereUnique({ id }).first();
};

export const findUserByEmail = async (email: string) => {
  return db.orm.public.User.whereUnique({ email }).first();
};

export const createUser = async (data: {
  name: string;
  email: string;
  passwordHash: string;
  tenantId: string;
  tenantRole?: TenantRole;
}) => {
  return db.orm.public.User.create({
    ...data,
    isActive: true,
    failedLoginAttempts: 0,
  });
};

export const updateUser = async (
  id: string,
  data: {
    name?: string;
    email?: string;
    isActive?: boolean;
    emailVerifiedAt?: Date | null;
    passwordHash?: string;
    tenantRole?: TenantRole;
  },
) => {
  return db.orm.public.User.whereUnique({ id }).update(data);
};

export const updateLastLogin = async (id: string) => {
  return db.orm.public.User.whereUnique({ id }).update({
    lastLoginAt: new Date(),
    failedLoginAttempts: 0,
    lockedUntil: null,
  });
};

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

// export const findUserStoreByPinLookupHash = async (
//   storeId: string,
//   pinLookupHash: string,
// ) => {
//   return db.orm.public.UserStore
//     .whereUnique({
//       storeId_pinLookupHash: {
//         storeId,
//         pinLookupHash,
//       },
//     })
//     .first();
// };


// export const incrementFailedPinAttempts = async (userStoreId: string) => {
//   const query = db.sql.public.UserStore.update((f, fns) => ({
//     failedPinAttempts: fns.raw`
//       ${f.failedPinAttempts} + 1
//     `.returns("pg/int4@1"),

//     pinLockedUntil: fns.raw`
//       CASE
//         WHEN ${f.failedPinAttempts} + 1 >= 5
//         THEN CURRENT_TIMESTAMP + make_interval(mins => 15)
//         ELSE ${f.pinLockedUntil}
//       END
//     `.returns("pg/timestamptz@1"),
//   }))
//     .where((f, fns) => fns.eq(f.id, userStoreId))
//     .returning("id", "failedPinAttempts", "pinLockedUntil")
//     .build();

//   const [userStore] = await db.query(query);

//   return userStore ?? null;
// };

// export const resetFailedPinAttempts = async (userStoreId: string) => {
//   return db.orm.public.UserStore.whereUnique({ id: userStoreId }).update({
//     failedPinAttempts: 0,
//     pinLockedUntil: null,
//   });
// };
