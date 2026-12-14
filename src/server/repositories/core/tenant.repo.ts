import "server-only";
import { db } from "../../prisma/db";
import type {
  TenantInput,
  UpdateTenantInput,
} from "../../validators/core/tenant.schema";

export const findTenantById = async (id: string) => {
  return db.orm.public.Tenant.whereUnique({ id }).first();
};

export const findTenantBySlug = async (slug: string) => {
  return db.orm.public.Tenant.whereUnique({ slug }).first();
};

export const createTenant = async (data: TenantInput) => {
  return db.orm.public.Tenant.create({
    ...data,
  });
};

export const updateTenant = async (data: UpdateTenantInput, id: string) => {
  return db.orm.public.Tenant.whereUnique({ id }).update(data);
};

export const softDeleteTenant = async (id: string) => {
  return db.orm.public.Tenant.whereUnique({ id }).update({
    isActive: false,
    deletedAt: new Date(),
  });
};