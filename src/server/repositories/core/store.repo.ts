import "server-only";

import { db, type DbClient } from "../../prisma/db";
import type { StoreInput, UpdateStoreInput } from "../../validators/core/store.schema";
// Store scoped to a tenant. Uses the same [id, tenantId] unique key that the
// other models' foreign keys point at.
export const findStoreByIdForTenant = async (id: string, tenantId: string) => {
  return db.orm.public.Store.whereUnique({ id, tenantId }).first();
};

export const findActiveStoreByIdForTenant = async (
  id: string,
  tenantId: string,
) => {
  return db.orm.public.Store.where({
    id,
    tenantId,
    isActive: true,
    deletedAt: null,
  }).first();
};

export const findStoreByCode = async (tenantId: string, code: string) => {
  return db.orm.public.Store.whereUnique({ tenantId, code }).first();
};

export const findStoresByTenantId = async (
  tenantId: string,
  client: DbClient = db,
) => {
  return client.orm.public.Store.where({
    tenantId,
    isActive: true,
    deletedAt: null,
  }).all()
};

export const createStore = async (data: StoreInput, tenantId: string) => {
  return db.orm.public.Store.create({
    ...data,
    tenantId,
  });
};

export const updateStore = async (
  data: UpdateStoreInput,
  id: string,
  tenantId: string,
) => {
  return db.orm.public.Store.whereUnique({ id, tenantId }).update(data);
};

export const softDeleteStore = async (id: string, tenantId: string) => {
  return db.orm.public.Store.whereUnique({ id, tenantId }).update({
    isActive: false,
    deletedAt: new Date(),
  });
};

export const reactivateStore = (id: string, tenantId: string) =>
  db.orm.public.Store.whereUnique({ id, tenantId }).update({
    isActive: true,
    deletedAt: null,
  });
