import "server-only";

import AppError from "../utils/error";

import {
  createStore as createStoreRecord,
  findStoreById,
  findStoreByCode,
  findStoresByTenantId,
  updateStore as updateStoreRecord,
  softDeleteStore as softDeleteStoreRecord,
} from "../repositories/store.repo";

import { getTenantById } from "./tenant.service";

import type { StoreInput, UpdateStoreInput } from "../validators/store.schema";

export const createStore = async (data: StoreInput, tenantId: string) => {
  await getTenantById(tenantId);

  if (data.tenantId !== tenantId) {
    throw new AppError("Tenant ID mismatch", 403);
  }

  const existingStore = await findStoreByCode(tenantId, data.code);

  if (existingStore) {
    throw new AppError("A store with this code already exists", 409);
  }

  return createStoreRecord(data);
};

export const getStoreById = async (storeId: string) => {
  const store = await findStoreById(storeId);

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

  const store = await getStoreById(storeId);

  if (store.tenantId !== tenantId) {
    throw new AppError("You cannot update another tenant's store", 403);
  }

  return updateStoreRecord(data, storeId);
};

export const deactivateStore = async (storeId: string, tenantId: string) => {
  await getTenantById(tenantId);

  const store = await getStoreById(storeId);

  if (store.tenantId !== tenantId) {
    throw new AppError("You cannot deactivate another tenant's store", 403);
  }

  return softDeleteStoreRecord(storeId);
};
