
import { localDb, type LocalOutbox } from "../db/local-db";

// ============================================
// Types
// ============================================

export type SaveOutboxInput = LocalOutbox;

export type GetOutboxOptions = {
  limit?: number;
};

export type UpdateOutboxInput = {
  status?: LocalOutbox["status"];
  attempts?: number;
};

// ============================================
// Save operation
// ============================================

export async function saveOutboxOperation(
  operation: SaveOutboxInput,
): Promise<void> {
  await localDb.outbox.put(operation);
}

// ============================================
// Bulk save operations
// ============================================

export async function saveOutboxOperations(
  operations: SaveOutboxInput[],
): Promise<void> {
  if (operations.length === 0) return;

  await localDb.outbox.bulkPut(operations);
}

// ============================================
// Find operation by ID
// ============================================

export async function findOutboxOperationById(
  tenantId: string,
  storeId: string,
  operationId: string,
): Promise<LocalOutbox | undefined> {
  return localDb.outbox
    .where("id")
    .equals(operationId)
    .filter(
      (operation) =>
        operation.tenantId === tenantId &&
        operation.storeId === storeId,
    )
    .first();
}

// ============================================
// Get pending operations
// ============================================

export async function findPendingOutboxOperations(
  tenantId: string,
  storeId: string,
  options: GetOutboxOptions = {},
): Promise<LocalOutbox[]> {
  const { limit } = options;

  const query = localDb.outbox
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (operation) =>
        operation.storeId === storeId &&
        operation.status === "PENDING",
    )
    .sortBy("createdAt");

  if (limit !== undefined) {
    return (await query).slice(0, Math.max(0, limit));
  }

  return query;
}

// ============================================
// Get failed operations
// ============================================

export async function findFailedOutboxOperations(
  tenantId: string,
  storeId: string,
  limit = 50,
): Promise<LocalOutbox[]> {
  return localDb.outbox
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (operation) =>
        operation.storeId === storeId &&
        operation.status === "FAILED",
    )
    .sortBy("createdAt")
    .then((operations) =>
      operations.slice(0, Math.max(0, limit)),
    );
}

// ============================================
// Claim pending operations
// ============================================

export async function claimPendingOutboxOperations(
  tenantId: string,
  storeId: string,
  limit = 10,
): Promise<LocalOutbox[]> {
  if (limit <= 0) return [];

  return localDb.transaction(
    "rw",
    localDb.outbox,
    async () => {
      const operations = await localDb.outbox
        .where("tenantId")
        .equals(tenantId)
        .filter(
          (operation) =>
            operation.storeId === storeId &&
            operation.status === "PENDING",
        )
        .sortBy("createdAt");

      const claimed = operations.slice(0, limit);
      const now = Date.now();

      for (const operation of claimed) {
        await localDb.outbox.update(operation.id, {
          status: "PROCESSING",
          updatedAt: now,
        });
      }

      return claimed.map((operation) => ({
        ...operation,
        status: "PROCESSING" as const,
        updatedAt: now,
      }));
    },
  );
}

// ============================================
// Mark operation as processing
// ============================================

export async function markOutboxOperationAsProcessing(
  tenantId: string,
  storeId: string,
  operationId: string,
): Promise<number> {
  return localDb.outbox
    .where("id")
    .equals(operationId)
    .filter(
      (operation) =>
        operation.tenantId === tenantId &&
        operation.storeId === storeId &&
        operation.status === "PENDING",
    )
    .modify({
      status: "PROCESSING",
      updatedAt: Date.now(),
    });
}

// ============================================
// Mark operation as pending
// ============================================

export async function markOutboxOperationAsPending(
  tenantId: string,
  storeId: string,
  operationId: string,
): Promise<number> {
  return localDb.outbox
    .where("id")
    .equals(operationId)
    .filter(
      (operation) =>
        operation.tenantId === tenantId &&
        operation.storeId === storeId,
    )
    .modify({
      status: "PENDING",
      updatedAt: Date.now(),
    });
}

// ============================================
// Increment retry attempts
// ============================================

export async function incrementOutboxAttempts(
  tenantId: string,
  storeId: string,
  operationId: string,
): Promise<number> {
  return localDb.transaction(
    "rw",
    localDb.outbox,
    async () => {
      const operation = await localDb.outbox
        .where("id")
        .equals(operationId)
        .filter(
          (item) =>
            item.tenantId === tenantId &&
            item.storeId === storeId,
        )
        .first();

      if (!operation) return 0;

      return localDb.outbox.update(operationId, {
        attempts: operation.attempts + 1,
        updatedAt: Date.now(),
      });
    },
  );
}

// ============================================
// Mark operation as failed
// ============================================

export async function markOutboxOperationAsFailed(
  tenantId: string,
  storeId: string,
  operationId: string,
): Promise<number> {
  return localDb.outbox
    .where("id")
    .equals(operationId)
    .filter(
      (operation) =>
        operation.tenantId === tenantId &&
        operation.storeId === storeId,
    )
    .modify({
      status: "FAILED",
      updatedAt: Date.now(),
    });
}

// ============================================
// Retry failed operation
// ============================================

export async function retryFailedOutboxOperation(
  tenantId: string,
  storeId: string,
  operationId: string,
): Promise<number> {
  return localDb.outbox
    .where("id")
    .equals(operationId)
    .filter(
      (operation) =>
        operation.tenantId === tenantId &&
        operation.storeId === storeId &&
        operation.status === "FAILED",
    )
    .modify({
      status: "PENDING",
      updatedAt: Date.now(),
    });
}

// ============================================
// Recover stale processing operations
// ============================================

export async function recoverStaleOutboxOperations(
  tenantId: string,
  storeId: string,
  staleAfterMs: number,
): Promise<number> {
  if (staleAfterMs <= 0) {
    throw new Error("staleAfterMs must be greater than zero");
  }

  const cutoff = Date.now() - staleAfterMs;

  return localDb.outbox
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (operation) =>
        operation.storeId === storeId &&
        operation.status === "PROCESSING" &&
        operation.updatedAt < cutoff,
    )
    .modify({
      status: "PENDING",
      updatedAt: Date.now(),
    });
}

// ============================================
// Delete operation
// ============================================

export async function deleteOutboxOperation(
  tenantId: string,
  storeId: string,
  operationId: string,
): Promise<void> {
  await localDb.outbox
    .where("id")
    .equals(operationId)
    .filter(
      (operation) =>
        operation.tenantId === tenantId &&
        operation.storeId === storeId,
    )
    .delete();
}

// ============================================
// Clear operations for a store
// ============================================

export async function clearOutboxByStore(
  tenantId: string,
  storeId: string,
): Promise<void> {
  await localDb.outbox
    .where("tenantId")
    .equals(tenantId)
    .filter(
      (operation) => operation.storeId === storeId,
    )
    .delete();
}
