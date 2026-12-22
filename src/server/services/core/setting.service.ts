
import "server-only";

import {
  createTenantSetting,
  findTenantSetting,
  findTenantSettings,
  updateTenantSetting,
  deleteTenantSetting,
  findStoreSetting,
  findStoreSettings,
  createStoreSetting,
  updateStoreSetting,
  deleteStoreSetting,
} from "../../repositories/core/setting.repo";

import {
  createTenantSettingSchema,
  updateTenantSettingSchema,
  createStoreSettingSchema,
  updateStoreSettingSchema,
} from "../../validators/core/settings.schema";

import AppError from "../../utils/error";

// ============================================
// TENANT SETTINGS
// ============================================

export const getTenantSettingService = async (
  tenantId: string,
  key: string,
) => {
  const tenantSetting = await findTenantSetting(tenantId, key);

  if (!tenantSetting) {
    throw new AppError("Setting not found", 404);
  }

  return tenantSetting;
};

export const getTenantSettingsService = (tenantId: string) => {
  return findTenantSettings(tenantId);
};

export const createTenantSettingService = async (
  tenantId: string,
  key: string,
  value: unknown,
) => {
  const tenantSetting = await findTenantSetting(tenantId, key);

  if (tenantSetting) {
    throw new AppError("Setting already exists", 409);
  }

  const validatedData = createTenantSettingSchema.parse({
    key,
    value,
  });

  return createTenantSetting(tenantId, validatedData);
};

export const updateTenantSettingService = async (
  tenantId: string,
  key: string,
  value: unknown,
) => {
  await getTenantSettingService(tenantId, key);

  const validatedData = updateTenantSettingSchema.parse({
    value,
  });

  return updateTenantSetting(tenantId, key, validatedData);
};

export const deleteTenantSettingService = async (
  tenantId: string,
  key: string,
) => {
  await getTenantSettingService(tenantId, key);

  return deleteTenantSetting(tenantId, key);
};

// ============================================
// STORE SETTINGS
// ============================================

export const getStoreSettingService = async (
  tenantId: string,
  storeId: string,
  key: string,
) => {
  const storeSetting = await findStoreSetting(
    tenantId,
    storeId,
    key,
  );

  if (!storeSetting) {
    throw new AppError("Store setting not found", 404);
  }

  return storeSetting;
};

export const getStoreSettingsService = (
  tenantId: string,
  storeId: string,
) => {
  return findStoreSettings(tenantId, storeId);
};

export const createStoreSettingService = async (
  tenantId: string,
  storeId: string,
  key: string,
  value: unknown,
) => {
  const storeSetting = await findStoreSetting(
    tenantId,
    storeId,
    key,
  );

  if (storeSetting) {
    throw new AppError("Store setting already exists", 409);
  }

  const validatedData = createStoreSettingSchema.parse({
    key,
    value,
  });

  return createStoreSetting(
    tenantId,
    storeId,
    validatedData,
  );
};

export const updateStoreSettingService = async (
  tenantId: string,
  storeId: string,
  key: string,
  value: unknown,
) => {
  await getStoreSettingService(tenantId, storeId, key);

  const validatedData = updateStoreSettingSchema.parse({
    value,
  });

  return updateStoreSetting(
    tenantId,
    storeId,
    key,
    validatedData,
  );
};

export const deleteStoreSettingService = async (
  tenantId: string,
  storeId: string,
  key: string,
) => {
  await getStoreSettingService(tenantId, storeId, key);

  return deleteStoreSetting(tenantId, storeId, key);
};

// ============================================
// EFFECTIVE STORE SETTING
// ============================================

export const getEffectiveStoreSettingService = async <T = unknown>(
  tenantId: string,
  storeId: string,
  key: string,
  defaultValue?: T,
) => {
  // 1. Check store-level override.
  const storeSetting = await findStoreSetting(
    tenantId,
    storeId,
    key,
  );

  if (storeSetting) {
    return {
      value: storeSetting.value as T,
      source: "STORE" as const,
    };
  }

  // 2. Fall back to tenant-level setting.
  const tenantSetting = await findTenantSetting(tenantId, key);

  if (tenantSetting) {
    return {
      value: tenantSetting.value as T,
      source: "TENANT" as const,
    };
  }

  // 3. Fall back to application default.
  return {
    value: defaultValue,
    source: "DEFAULT" as const,
  };
};

export const getEffectiveStoreSettingsService = async (tenantId: string, storeId: string) => {
  const [tenantSettings, storeSettings] = await Promise.all([
    findTenantSettings(tenantId),
    findStoreSettings(tenantId, storeId),
  ]);
  const effective = new Map<string, { key: string; value: unknown; source: "TENANT" | "STORE" }>(tenantSettings.map((setting) => [setting.key, {
    key: setting.key,
    value: setting.value,
    source: "TENANT" as const,
  }]));
  for (const setting of storeSettings) {
    effective.set(setting.key, { key: setting.key, value: setting.value, source: "STORE" as const });
  }
  return [...effective.values()].sort((a, b) => a.key.localeCompare(b.key));
};
