import "server-only";
import { db } from "../../prisma/db";

import type {
  CreateTenantSettingInput,
  UpdateTenantSettingInput,
  CreateStoreSettingInput,
  UpdateStoreSettingInput,
} from "../../validators/core/settings.schema";

export const findTenantSetting = async (tenantId: string, key: string) => {
  return db.orm.public.TenantSetting.whereUnique({ tenantId, key }).first();
};

export const findTenantSettings = async (tenantId: string) => {
  return db.orm.public.TenantSetting.where({ tenantId }).all();
};

export const createTenantSetting = async (
  tenantId: string,
  data: CreateTenantSettingInput,
) => {
  return db.orm.public.TenantSetting.create({
    ...data,
    tenantId,
  });
};

export const updateTenantSetting = async (
  tenantId: string,
  key: string,
  data: UpdateTenantSettingInput,
) => {
  return db.orm.public.TenantSetting.whereUnique({
    tenantId,
    key,
  }).update(data);
};

export const deleteTenantSetting = async (tenantId: string, key: string) => {
  return db.orm.public.TenantSetting.whereUnique({ tenantId, key }).delete();
};

const storeSetting = (tenantId: string, storeId: string, key: string) =>
  db.orm.public.StoreSetting.whereUnique({ storeId, key }).where({ tenantId });

export const findStoreSetting = async (
  tenantId: string,
  storeId: string,
  key: string,
) => storeSetting(tenantId, storeId, key).first();

export const findStoreSettings = async (tenantId: string, storeId: string) => {
  return db.orm.public.StoreSetting.where({ storeId, tenantId }).all();
};

export const createStoreSetting = async (
  tenantId: string,
  storeId: string,
  data: CreateStoreSettingInput,
) => {
  return db.orm.public.StoreSetting.create({
    ...data,
    tenantId,
    storeId,
  });
};

export const updateStoreSetting = async (
  tenantId: string,
  storeId: string,
  key: string,
  data: UpdateStoreSettingInput,
) => storeSetting(tenantId, storeId, key).update(data);

export const deleteStoreSetting = async (
  tenantId: string,
  storeId: string,
  key: string,
) => storeSetting(tenantId, storeId, key).delete();
