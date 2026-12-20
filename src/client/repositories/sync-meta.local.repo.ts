
import { localDb, type LocalSyncMeta } from "../db/local-db";

// ============================================
// Types
// ============================================

export type SaveSyncMetaInput = LocalSyncMeta;

export type UpdateSyncMetaInput = {
  lastSyncedAt?: number | null;
  lastSyncCursor?: string | null;
};

// ============================================
// Generate sync metadata key
// ============================================

export function createSyncMetaKey(
  tenantId: string,
  storeId: string,
): string {
  return `${tenantId}:${storeId}`;
}

// ============================================
// Find sync metadata
// ============================================

export async function findSyncMeta(
  tenantId: string,
  storeId: string,
): Promise<LocalSyncMeta | undefined> {
  const key = createSyncMetaKey(tenantId, storeId);

  const meta = await localDb.syncMeta.get(key);

  if (
    !meta ||
    meta.tenantId !== tenantId ||
    meta.storeId !== storeId
  ) {
    return undefined;
  }

  return meta;
}

// ============================================
// Create or update sync metadata
// ============================================

export async function saveSyncMeta(
  input: SaveSyncMetaInput,
): Promise<void> {
  const expectedKey = createSyncMetaKey(
    input.tenantId,
    input.storeId,
  );

  if (input.key !== expectedKey) {
    throw new Error("Invalid sync metadata key");
  }

  await localDb.syncMeta.put(input);
}

// ============================================
// Update sync metadata
// ============================================

export async function updateSyncMeta(
  tenantId: string,
  storeId: string,
  input: UpdateSyncMetaInput,
): Promise<number> {
  const key = createSyncMetaKey(tenantId, storeId);

  const existing = await findSyncMeta(tenantId, storeId);

  if (!existing) {
    return 0;
  }

  return localDb.syncMeta.update(key, {
    ...input,
    updatedAt: Date.now(),
  });
}

// ============================================
// Initialize sync metadata
// ============================================

export async function initializeSyncMeta(
  tenantId: string,
  storeId: string,
): Promise<LocalSyncMeta> {
  const key = createSyncMetaKey(tenantId, storeId);

  return localDb.transaction(
    "rw",
    localDb.syncMeta,
    async () => {
      const existing = await localDb.syncMeta.get(key);

      if (
        existing &&
        existing.tenantId === tenantId &&
        existing.storeId === storeId
      ) {
        return existing;
      }

      const meta: LocalSyncMeta = {
        key,
        tenantId,
        storeId,
        lastSyncedAt: null,
        lastSyncCursor: null,
        updatedAt: Date.now(),
      };

      await localDb.syncMeta.put(meta);

      return meta;
    },
  );
}

// ============================================
// Mark synchronization successful
// ============================================

export async function markSyncCompleted(
  tenantId: string,
  storeId: string,
  cursor: string | null = null,
): Promise<void> {
  const key = createSyncMetaKey(tenantId, storeId);

  await localDb.syncMeta.put({
    key,
    tenantId,
    storeId,
    lastSyncedAt: Date.now(),
    lastSyncCursor: cursor,
    updatedAt: Date.now(),
  });
}

// ============================================
// Reset synchronization metadata
// ============================================

export async function resetSyncMeta(
  tenantId: string,
  storeId: string,
): Promise<number> {
  const key = createSyncMetaKey(tenantId, storeId);

  return localDb.syncMeta
    .where("key")
    .equals(key)
    .filter(
      (meta) =>
        meta.tenantId === tenantId &&
        meta.storeId === storeId,
    )
    .modify({
      lastSyncedAt: null,
      lastSyncCursor: null,
      updatedAt: Date.now(),
    });
}

// ============================================
// Delete synchronization metadata
// ============================================

export async function deleteSyncMeta(
  tenantId: string,
  storeId: string,
): Promise<void> {
  const key = createSyncMetaKey(tenantId, storeId);

  await localDb.syncMeta
    .where("key")
    .equals(key)
    .filter(
      (meta) =>
        meta.tenantId === tenantId &&
        meta.storeId === storeId,
    )
    .delete();
}
