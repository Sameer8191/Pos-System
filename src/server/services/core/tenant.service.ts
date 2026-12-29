import "server-only";

import AppError from "../../utils/error";

import {
  createTenant as createTenantRecord,
  findTenantById,
  findTenantBySlug,
  updateTenant as updateTenantRecord,
  softDeleteTenant,
} from "../../repositories/core/tenant.repo";

import type {
  TenantInput,
  UpdateTenantInput,
} from "../../validators/core/tenant.schema";
import type { InitialSetupInput } from "../../validators/core/auth.schema";
import { db } from "../../prisma/db";
import { hashPassword } from "../../auth/password";
import { withDbErrors } from "../../utils/prisma-error";
import { withDbRetry } from "../../utils/db-retry";

const RESERVED_TENANT_SLUGS = [
  "admin",
  "api",
  "www",
  "root",
  "system",
  "support",
  "help",
  "login",
  "register",
  "dashboard",
  "settings",
];

export const createTenant = async (data: TenantInput) => {
  const slug = data.slug;

  if (RESERVED_TENANT_SLUGS.includes(slug)) {
    throw new AppError("This tenant slug is reserved", 400);
  }

  const existingTenant = await findTenantBySlug(slug);

  if (existingTenant) {
    throw new AppError("A tenant with this slug already exists", 409);
  }

  return createTenantRecord(data);
};

export const registerFirstOwner = async (data: InitialSetupInput) => {
  if (RESERVED_TENANT_SLUGS.includes(data.tenantSlug)) {
    throw new AppError("This tenant slug is reserved", 400);
  }
  const passwordHash = await hashPassword(data.password);
  return withDbErrors(() => withDbRetry(() => db.transaction(async (tx) => {
    const existingTenant = await tx.orm.public.Tenant.first();
    if (existingTenant) {
      throw new AppError("Initial setup has already been completed", 409);
    }
    const tenant = await tx.orm.public.Tenant.create({
      name: data.tenantName,
      slug: data.tenantSlug,
    });
    const owner = await tx.orm.public.User.create({
      name: data.name,
      email: data.email,
      passwordHash,
      tenantId: tenant.id,
      tenantRole: "OWNER",
      isActive: true,
    });
    const store = await tx.orm.public.Store.create({
      name: data.storeName,
      code: data.storeCode,
      tenantId: tenant.id,
    });
    return {
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
      owner: { id: owner.id, name: owner.name, email: owner.email, tenantRole: owner.tenantRole },
      store: { id: store.id, name: store.name, code: store.code },
    };
  }, { isolationLevel: "Serializable" })));
};

export const getTenantById = async (id: string) => {
  const tenant = await findTenantById(id);

  if (!tenant || tenant.deletedAt || !tenant.isActive) {
    throw new AppError("Tenant not found or inactive", 404);
  }

  return tenant;
};

export const getTenantBySlug = async (slug: string) => {
  if (!slug) {
    throw new AppError("Tenant not found or inactive", 404);
  }

  const tenant = await findTenantBySlug(slug);

  if (!tenant || !tenant.isActive || tenant.deletedAt) {
    throw new AppError("Tenant not found or inactive", 404);
  }

  return tenant;
};

export const updateTenant = async (id: string, data: UpdateTenantInput) => {
  await getTenantById(id);

  return updateTenantRecord(data, id);
};

export const deactivateTenant = async (id: string) => {
  await getTenantById(id);

  return softDeleteTenant(id);
};
