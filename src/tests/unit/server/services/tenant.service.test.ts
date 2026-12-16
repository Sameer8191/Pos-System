import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../../../../server/repositories/core/tenant.repo", () => ({
  createTenant: vi.fn(),
  findTenantById: vi.fn(),
  findTenantBySlug: vi.fn(),
  softDeleteTenant: vi.fn(),
  updateTenant: vi.fn(),
}));

import {
  createTenant as createTenantRecord,
  findTenantById,
  findTenantBySlug,
} from "../../../../server/repositories/core/tenant.repo";
import {
  createTenant,
  getTenantById,
  getTenantBySlug,
} from "../../../../server/services/core/tenant.service";

const tenant = {
  id: "tenant-1",
  name: "Store One",
  slug: "store-one",
  createdAt: new Date("2025-01-01T00:00:00Z"),
  updatedAt: new Date("2025-01-01T00:00:00Z"),
  isActive: true,
  deletedAt: null,
};

describe("tenant service", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("creates tenants only when the slug is available and not reserved", async () => {
    await expect(createTenant({ name: "Admin", slug: "admin" })).rejects
      .toMatchObject({ statusCode: 400 });
    expect(findTenantBySlug).not.toHaveBeenCalled();

    vi.mocked(findTenantBySlug).mockResolvedValue(tenant);
    await expect(createTenant({ name: "Store One", slug: tenant.slug })).rejects
      .toMatchObject({ statusCode: 409 });
    expect(createTenantRecord).not.toHaveBeenCalled();

    vi.mocked(findTenantBySlug).mockResolvedValue(null);
    vi.mocked(createTenantRecord).mockResolvedValue(tenant);
    await expect(
      createTenant({ name: tenant.name, slug: tenant.slug }),
    ).resolves.toEqual(tenant);
  });

  it("returns active tenants and rejects missing, deleted, or inactive tenants", async () => {
    vi.mocked(findTenantById).mockResolvedValue(tenant);
    vi.mocked(findTenantBySlug).mockResolvedValue(tenant);
    await expect(getTenantById(tenant.id)).resolves.toEqual(tenant);
    await expect(getTenantBySlug(tenant.slug)).resolves.toEqual(tenant);

    vi.mocked(findTenantById).mockResolvedValue(null);
    await expect(getTenantById("missing")).rejects.toMatchObject({
      statusCode: 404,
    });
    vi.mocked(findTenantBySlug).mockResolvedValue({
      ...tenant,
      deletedAt: new Date(),
    });
    await expect(getTenantBySlug(tenant.slug)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(getTenantBySlug("")).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
