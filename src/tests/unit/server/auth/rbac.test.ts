import { describe, expect, it } from "vitest";
import {
  hasAnyStorePermission,
  hasAnyTenantPermission,
  hasStorePermission,
  hasTenantPermission,
  VALID_STORE_ROLES,
  VALID_TENANT_ROLES,
} from "../../../../server/auth/rbac";

describe("role-based permissions", () => {
  it("grants tenant permissions only to owner and admin", () => {
    expect(VALID_TENANT_ROLES).toEqual(["OWNER", "ADMIN", "MEMBER"]);
    expect(hasTenantPermission("OWNER", "settings:manage")).toBe(true);
    expect(hasTenantPermission("ADMIN", "sales:create")).toBe(true);
    expect(hasTenantPermission("MEMBER", "sales:read")).toBe(false);
    expect(hasAnyTenantPermission("MEMBER", [])).toBe(false);
  });

  it("applies store-role permissions and any-permission checks", () => {
    expect(VALID_STORE_ROLES).toEqual(["MANAGER", "CASHIER"]);
    expect(hasStorePermission("CASHIER", "sales:create")).toBe(true);
    expect(hasStorePermission("CASHIER", "inventory:manage")).toBe(false);
    expect(
      hasAnyStorePermission("MANAGER", ["settings:manage", "reports:read"]),
    ).toBe(true);
    expect(hasAnyStorePermission("CASHIER", ["reports:read"])).toBe(false);
  });
});
