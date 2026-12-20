
import { localDb, type LocalSetting } from "../db/local-db";

// ============================================
// Types
// ============================================

export type SaveLocalSettingInput = LocalSetting;

export type UpdateLocalSettingInput = {
  value: unknown;
};

// ============================================
// Generate setting key
// ============================================

export function createLocalSettingKey(
  tenantId: string,
  storeId: string | null,
  key: string,
): string {
  return `${tenantId}:${storeId ?? "tenant"}:${key}`;
}

// ============================================
// Find setting by key
// ============================================

export async function findLocalSetting(
  tenantId: string,
  storeId: string | null,
  key: string,
): Promise<LocalSetting | undefined> {
  const id = createLocalSettingKey(tenantId, storeId, key);

  const setting = await localDb.settings.get(id);

  if (
    !setting ||
    setting.tenantId !== tenantId ||
    setting.storeId !== storeId
  ) {
    return undefined;
  }

  return setting;
}

// ============================================
// Get setting value
// ============================================

export async function getLocalSettingValue<T = unknown>(
  tenantId: string,
  storeId: string | null,
  key: string,
): Promise<T | undefined> {
  const setting = await findLocalSetting(tenantId, storeId, key);

  return setting?.value as T | undefined;
}

// ============================================
// Save setting
// ============================================

export async function saveLocalSetting(
  input: SaveLocalSettingInput,
): Promise<void> {
  const expectedId = createLocalSettingKey(
    input.tenantId,
    input.storeId,
    input.key,
  );

  if (input.id !== expectedId) {
    throw new Error("Invalid local setting ID.");
  }

  await localDb.settings.put(input);
}

// ============================================
// Bulk save settings
// ============================================

export async function saveLocalSettings(
  settings: SaveLocalSettingInput[],
): Promise<void> {
  if (settings.length === 0) return;

  for (const setting of settings) {
    const expectedId = createLocalSettingKey(
      setting.tenantId,
      setting.storeId,
      setting.key,
    );

    if (setting.id !== expectedId) {
      throw new Error("Invalid local setting ID.");
    }
  }

  await localDb.settings.bulkPut(settings);
}

// ============================================
// Update setting value
// ============================================

export async function updateLocalSetting(
  tenantId: string,
  storeId: string | null,
  key: string,
  input: UpdateLocalSettingInput,
): Promise<number> {
  const setting = await findLocalSetting(tenantId, storeId, key);

  if (!setting) return 0;

  return localDb.settings.update(setting.id, {
    value: input.value,
    updatedAt: Date.now(),
  });
}

// ============================================
// Get all settings for tenant
// ============================================

export async function findLocalSettingsByTenant(
  tenantId: string,
): Promise<LocalSetting[]> {
  return localDb.settings.where("tenantId").equals(tenantId).toArray();
}

// ============================================
// Get all settings for store
// ============================================

export async function findLocalSettingsByStore(
  tenantId: string,
  storeId: string,
): Promise<LocalSetting[]> {
  return localDb.settings
    .where("tenantId")
    .equals(tenantId)
    .filter((setting) => setting.storeId === storeId)
    .toArray();
}

// ============================================
// Get effective setting
// Store setting takes priority
// ============================================

export async function getEffectiveLocalSetting<T = unknown>(
  tenantId: string,
  storeId: string,
  key: string,
): Promise<T | undefined> {
  const storeSetting = await findLocalSetting(tenantId, storeId, key);

  if (storeSetting) {
    return storeSetting.value as T;
  }

  const tenantSetting = await findLocalSetting(tenantId, null, key);

  return tenantSetting?.value as T | undefined;
}

// ============================================
// Delete setting
// ============================================

export async function deleteLocalSetting(
  tenantId: string,
  storeId: string | null,
  key: string,
): Promise<void> {
  const id = createLocalSettingKey(tenantId, storeId, key);

  const setting = await localDb.settings.get(id);

  if (
    !setting ||
    setting.tenantId !== tenantId ||
    setting.storeId !== storeId
  ) {
    return;
  }

  await localDb.settings.delete(id);
}

// ============================================
// Clear tenant settings
// ============================================

export async function clearLocalSettingsByTenant(
  tenantId: string,
): Promise<void> {
  await localDb.settings.where("tenantId").equals(tenantId).delete();
}

// ============================================
// Clear store settings
// ============================================

export async function clearLocalSettingsByStore(
  tenantId: string,
  storeId: string,
): Promise<void> {
  await localDb.settings
    .where("tenantId")
    .equals(tenantId)
    .filter((setting) => setting.storeId === storeId)
    .delete();
}
