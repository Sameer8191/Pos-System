import "server-only";

import AppError from "../../utils/error";

import {
  createStore as createStoreRecord,
  findStoreByIdForTenant,
  findStoreByCode,
  findStoresByTenantId,
  updateStore as updateStoreRecord,
  softDeleteStore as softDeleteStoreRecord,
} from "../../repositories/core/store.repo";

import { getTenantById } from "../core/tenant.service";

import type { StoreInput, UpdateStoreInput } from "../../validators/core/store.schema";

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
  await getStoreById(storeId, tenantId);

  return softDeleteStoreRecord(storeId, tenantId);
};
