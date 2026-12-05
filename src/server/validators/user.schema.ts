import { z } from "zod";

import type { TenantRole, StoreRole } from "../auth/rbac";

const TENANT_ROLES = [
  "OWNER",
  "ADMIN",
  "MEMBER",
] as const satisfies readonly TenantRole[];

const STORE_ROLES = [
  "MANAGER",
  "CASHIER",
] as const satisfies readonly StoreRole[];

export const tenantRoleSchema = z.enum(TENANT_ROLES);

export const storeRoleSchema = z.enum(STORE_ROLES);

const storeIdSchema = z.cuid2("Invalid store ID");

export const createUserSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(50, "Name cannot exceed 50 characters"),

  email: z.email("Please enter a valid email address").trim().toLowerCase(),

  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .refine(
      (password) => Buffer.byteLength(password, "utf8") <= 72,
      "Password cannot exceed 72 bytes",
    ),

  tenantRole: tenantRoleSchema,

  stores: z
    .array(
      z.strictObject({
        storeId: storeIdSchema,
        role: storeRoleSchema,
      }),
    )
    .superRefine((stores, ctx) => {
      const storeIds = stores.map((store) => store.storeId);

      if (new Set(storeIds).size !== storeIds.length) {
        ctx.addIssue({
          code: "custom",
          message: "Duplicate store assignments are not allowed",
        });
      }
    }),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = createUserSchema
  .omit({ stores: true, password: true })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required to update the user",
  });

export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const updateUserStoresSchema = z.strictObject({
  stores: z.array(
    z.strictObject({
      storeId: storeIdSchema,
      role: storeRoleSchema,
    }),
  ),
});

export type UpdateUserStoresInput = z.infer<typeof updateUserStoresSchema>;

// // Reusable: also use this inside CreateUserInput's `stores` field
// export const storeAssignmentSchema = z.object({
//   storeId: z.uuid(),
//   role: storeRoleSchema,
// });

// export const assignUserStoreSchema = storeAssignmentSchema;

// export const updateUserStoreRoleSchema = z.object({
//   role: storeRoleSchema,
// });

// export type AssignUserStoreInput = z.infer<typeof assignUserStoreSchema>;
// export type UpdateUserStoreRoleInput = z.infer<typeof updateUserStoreRoleSchema>;
