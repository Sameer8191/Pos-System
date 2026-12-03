import "server-only";

import { db } from "../prisma/db";
import type { StoreInput, UpdateStoreInput } from "../validators/store.schema";

export const findStoreById = async (id: string) => {
  return db.orm.public.Store.whereUnique({ id }).first();
};

export const findStoreByCode = async (tenantId: string, code: string) => {
  return db.orm.public.Store.whereUnique({ tenantId, code }).first();
};

export const findStoresByTenantId = async (tenantId: string) => {
  return db.orm.public.Store.where({
    tenantId,
    isActive: true,
    deletedAt: null,
  });
};

export const createStore = async (data: StoreInput) => {
  return db.orm.public.Store.create({
    ...data,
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
