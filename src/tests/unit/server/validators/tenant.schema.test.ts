import { describe, expect, it } from "vitest";
import {
  createTenantSchema,
  tenantIdSchema,
  tenantSlugSchema,
  updateTenantSchema,
} from "../../../../server/validators/core/tenant.schema";

describe("tenant schemas", () => {
  it("trims valid tenant names and slugs", () => {
    expect(
      createTenantSchema.parse({ name: "  Store One ", slug: " store-one " }),
    ).toEqual({ name: "Store One", slug: "store-one" });
    expect(updateTenantSchema.parse({ name: " New Name " })).toEqual({
      name: "New Name",
    });
  });

  it("rejects malformed slugs and empty tenant identifiers", () => {
    expect(tenantSlugSchema.safeParse({ slug: "Bad--Slug" }).success).toBe(
      false,
    );
    expect(tenantIdSchema.safeParse({ tenantId: " " }).success).toBe(false);
  });
});
