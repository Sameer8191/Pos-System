import "server-only";

import AppError from "../../utils/error";

import {
  createStore as createStoreRecord,
  findStoreByIdForTenant,
  findStoreByCode,
  findStoresByTenantId,
  updateStore as updateStoreRecord,
  reactivateStore as reactivateStoreRecord,
} from "../../repositories/core/store.repo";

import { getTenantById } from "../core/tenant.service";

import type { StoreInput, UpdateStoreInput } from "../../validators/core/store.schema";
import { db } from "../../prisma/db";
import { findOpenShiftByStore } from "../../repositories/operations/shift.repo";

export const createStore = async (data: StoreInput, tenantId: string) => {
  await getTenantById(tenantId);

  const existingStore = await findStoreByCode(tenantId, data.code);

  if (existingStore) {
    throw new AppError("A store with this code already exists", 409);
  }

  return createStoreRecord(data, tenantId);
};

export const getStoreById = async (storeId: string, tenantId: string) => {
  const store = await findStoreByIdForTenant(storeId, tenantId);

  if (!store || !store.isActive || store.deletedAt) {
    throw new AppError("Store doesn't exist or is inactive", 404);
  }

  return store;
};

export const getStoresByTenantId = async (tenantId: string) => {
  await getTenantById(tenantId);

  const stores = await findStoresByTenantId(tenantId);

  return stores;
};

export const updateStore = async (
  data: UpdateStoreInput,
  storeId: string,
  tenantId: string,
) => {
  await getTenantById(tenantId);

  await getStoreById(storeId, tenantId);

  return updateStoreRecord(data, storeId, tenantId);
};

export const deactivateStore = async (storeId: string, tenantId: string) => {
  await getTenantById(tenantId);
  return db.transaction(async (tx) => {
    const store = await tx.orm.public.Store.where({ id: storeId, tenantId, isActive: true, deletedAt: null })
      .forNoKeyUpdate().first();
    if (!store) throw new AppError("Store doesn't exist or is inactive", 404);
    if (await findOpenShiftByStore(tenantId, storeId, tx)) {
      throw new AppError("Close the open shift before deactivating this store", 409);
    }
    return tx.orm.public.Store.whereUnique({ id: storeId, tenantId }).update({ isActive: false, deletedAt: new Date() });
  });
};

export const reactivateStore = async (storeId: string, tenantId: string) => {
  await getTenantById(tenantId);
  const store = await findStoreByIdForTenant(storeId, tenantId);
  if (!store) throw new AppError("Store not found", 404);
  if (store.isActive && !store.deletedAt) return store;
  return reactivateStoreRecord(storeId, tenantId);
};
