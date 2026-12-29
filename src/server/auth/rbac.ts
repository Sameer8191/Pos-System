import "server-only";
import type { Models } from "../prisma/contract.d"; // Adjust path to your contract.d.ts

export type TenantRole = NonNullable<
  Models.public_User["tenantRole"]
>;

export type StoreRole = NonNullable<
  Models.public_UserStore["role"]
>;

export const PERMISSIONS = [
  "users:manage",
  "products:read",
  "products:manage",
  "inventory:manage",
  "inventory:read",
  "sales:create",
  "sales:void",
  "sales:refund",
  "sales:discount",
  "customers:credit-limit",
  "cash:manage",
  "sales:read",
  "reports:read",
  "settings:manage",
  "sync:manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const TENANT_ROLE_PERMISSIONS: Record<TenantRole, readonly Permission[]> = {
  OWNER: PERMISSIONS,
  ADMIN: PERMISSIONS,
  MEMBER: [],
};

export const STORE_ROLE_PERMISSIONS: Record<StoreRole, readonly Permission[]> = {
  MANAGER: [
    "products:read",
    "products:manage",
    "inventory:manage",
    "inventory:read",
    "sales:create",
    "sales:void",
    "sales:refund",
    "sales:discount",
    "customers:credit-limit",
    "cash:manage",
    "sales:read",
    "reports:read",
    "sync:manage",
  ],
  CASHIER: ["products:read", "inventory:read", "sales:create", "sales:read"],
};

export const VALID_TENANT_ROLES = Object.keys(TENANT_ROLE_PERMISSIONS) as readonly TenantRole[];
export const VALID_STORE_ROLES = Object.keys(STORE_ROLE_PERMISSIONS) as readonly StoreRole[];

export const hasTenantPermission = (role: TenantRole, permission: Permission): boolean => {
  return TENANT_ROLE_PERMISSIONS[role].includes(permission);
};

export const hasStorePermission = (role: StoreRole, permission: Permission): boolean => {
  return STORE_ROLE_PERMISSIONS[role].includes(permission);
};

export const hasAnyTenantPermission = (
  role: TenantRole,
  permissions: readonly Permission[],
): boolean => {
  return permissions.some((permission) => hasTenantPermission(role, permission));
};

export const hasAnyStorePermission = (
  role: StoreRole,
  permissions: readonly Permission[],
): boolean => {
  return permissions.some((permission) => hasStorePermission(role, permission));
};
