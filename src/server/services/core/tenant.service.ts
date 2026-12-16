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
