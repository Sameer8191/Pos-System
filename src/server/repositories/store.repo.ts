import "server-only";

import { db, type DbClient } from "../prisma/db";
import type { StoreInput, UpdateStoreInput } from "../validators/store.schema";

export const findStoreById = async (id: string) => {
  return db.orm.public.Store.whereUnique({ id }).first();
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

export const updateStore = async (data: UpdateStoreInput, id: string) => {
  return db.orm.public.Store.whereUnique({ id }).update(data);
};

export const softDeleteStore = async (id: string) => {
  return db.orm.public.Store.whereUnique({ id }).update({
    isActive: false,
    deletedAt: new Date(),
  });
};
