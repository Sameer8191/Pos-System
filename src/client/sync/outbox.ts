import { localDb, type LocalDiscardedOutbox, type LocalOutbox } from "../db/local-db";

// ============================================
// Types
// ============================================

export type CreateOutboxInput = Pick<
  LocalOutbox,
  "tenantId" | "storeId" | "operation" | "entityType" | "entityId" | "payload"
>;

export type OutboxQueryOptions = {
  limit?: number;
};

const DEFAULT_BATCH_SIZE = 50;
const MAX_BATCH_SIZE = 500;

// ============================================
// Helpers
// ============================================

function createOperationId(): string {
  return crypto.randomUUID();
}

function getCurrentTimestamp(): number {
  return Date.now();
}

// ============================================
// Create outbox operation
// ============================================

export async function addOutboxOperation(
  input: CreateOutboxInput,
): Promise<LocalOutbox> {
  const now = getCurrentTimestamp();

  const operation: LocalOutbox = {
    id: createOperationId(),
    tenantId: input.tenantId,
    storeId: input.storeId,
    operation: input.operation,
    entityType: input.entityType,
    entityId: input.entityId,
    payload: input.payload,
    status: "PENDING",
    attempts: 0,
    createdAt: now,
    updatedAt: now,
  };

  await localDb.outbox.add(operation);

  return operation;
}

// ============================================
// Get outbox operation
// ============================================

export async function getOutboxOperation(
  operationId: string,
): Promise<LocalOutbox | undefined> {
  return localDb.outbox.get(operationId);
}

// ============================================
// Get pending operations
// ============================================

export async function getPendingOutboxOperations(
  options: OutboxQueryOptions = {},
): Promise<LocalOutbox[]> {
  const staleCutoff = getCurrentTimestamp() - 5 * 60 * 1000;
  const stale = await localDb.outbox.where("status").equals("PROCESSING")
    .filter((operation) => operation.updatedAt <= staleCutoff).toArray();
  if (stale.length) {
    await localDb.transaction("rw", localDb.outbox, async () => {
      await Promise.all(stale.map((operation) => localDb.outbox.update(operation.id, {
        status: "PENDING", updatedAt: getCurrentTimestamp(),
      })));
    });
  }
  const limit = Math.min(
    Math.max(options.limit ?? DEFAULT_BATCH_SIZE, 1),
    MAX_BATCH_SIZE,
  );

  const operations = await localDb.outbox
    .where("status")
    .equals("PENDING")
    .sortBy("createdAt");

  return operations.slice(0, limit);
}

// ============================================
// Get failed operations
// ============================================

export async function getFailedOutboxOperations(
  options: OutboxQueryOptions = {},
): Promise<LocalOutbox[]> {
  const limit = Math.min(
    Math.max(options.limit ?? DEFAULT_BATCH_SIZE, 1),
    MAX_BATCH_SIZE,
  );

  const operations = await localDb.outbox
    .where("status")
    .equals("FAILED")
    .sortBy("createdAt");

  return operations.slice(0, limit);
}

// ============================================
// Get pending operation count
// ============================================

export async function getPendingOutboxCount(
  tenantId?: string,
): Promise<number> {
  if (tenantId) {
    return localDb.outbox
      .where("status")
      .equals("PENDING")
      .filter((operation) => operation.tenantId === tenantId)
      .count();
  }

  return localDb.outbox.where("status").equals("PENDING").count();
}

// ============================================
// Mark operation as processing
// ============================================

export async function markOutboxOperationAsProcessing(
  operationId: string,
): Promise<boolean> {
  const operation = await localDb.outbox.get(operationId);

  if (!operation || operation.status !== "PENDING") {
    return false;
  }

  const updated = await localDb.outbox.update(operationId, {
    status: "PROCESSING",
    updatedAt: getCurrentTimestamp(),
  });

  return updated > 0;
}

// ============================================
// Mark operation as failed
// ============================================

export async function markOutboxOperationAsFailed(
  operationId: string,
): Promise<boolean> {
  const operation = await localDb.outbox.get(operationId);

  if (!operation) {
    return false;
  }

  const updated = await localDb.outbox.update(operationId, {
    status: "FAILED",
    attempts: operation.attempts + 1,
    updatedAt: getCurrentTimestamp(),
  });

  return updated > 0;
}

export async function markOutboxOperationAsConflicted(
  operationId: string,
  conflictCode: string,
  conflictMessage: string,
): Promise<boolean> {
  const operation = await localDb.outbox.get(operationId);
  if (!operation) return false;
  const updated = await localDb.outbox.update(operationId, {
    status: "CONFLICT",
    conflictCode,
    conflictMessage,
    attempts: operation.attempts + 1,
    updatedAt: getCurrentTimestamp(),
  });
  return updated > 0;
}

export async function getConflictedOutboxOperations(tenantId: string, storeId: string) {
  return localDb.outbox.where("status").equals("CONFLICT")
    .filter((operation) => operation.tenantId === tenantId && operation.storeId === storeId)
    .sortBy("createdAt");
}

export async function getDiscardedOutboxOperations(tenantId: string, storeId: string) {
  return localDb.discardedOutbox.where("tenantId").equals(tenantId)
    .filter((operation) => operation.storeId === storeId)
    .sortBy("discardedAt");
}

export async function retryConflictedOutboxOperation(operationId: string): Promise<boolean> {
  const operation = await localDb.outbox.get(operationId);
  if (!operation || operation.status !== "CONFLICT") return false;
  const updated = await localDb.outbox.update(operationId, {
    status: "PENDING", conflictCode: undefined, conflictMessage: undefined, updatedAt: getCurrentTimestamp(),
  });
  return updated > 0;
}

// ============================================
// Retry failed operation
// ============================================

export async function retryOutboxOperation(
  operationId: string,
): Promise<boolean> {
  const operation = await localDb.outbox.get(operationId);

  if (!operation || operation.status !== "FAILED") {
    return false;
  }

  const updated = await localDb.outbox.update(operationId, {
    status: "PENDING",
    conflictCode: undefined,
    conflictMessage: undefined,
    updatedAt: getCurrentTimestamp(),
  });

  return updated > 0;
}

// ============================================
// Retry all failed operations
// ============================================

export async function retryAllFailedOutboxOperations(
  tenantId?: string,
): Promise<number> {
  const operations = await localDb.outbox
    .where("status")
    .equals("FAILED")
    .toArray();

  const filteredOperations = tenantId
    ? operations.filter((operation) => operation.tenantId === tenantId)
    : operations;

  if (filteredOperations.length === 0) {
    return 0;
  }

  const now = getCurrentTimestamp();

  return localDb.transaction("rw", localDb.outbox, async () => {
    const updates = await Promise.all(
      filteredOperations.map((operation) =>
        localDb.outbox.update(operation.id, {
          status: "PENDING",
          conflictCode: undefined,
          conflictMessage: undefined,
          updatedAt: now,
        }),
      ),
    );

    return updates.filter((count) => count > 0).length;
  });
}

// ============================================
// Mark operation as synchronized
// ============================================

export async function markOutboxOperationAsSynced(
  operationId: string,
): Promise<boolean> {
  return localDb.transaction("rw", localDb.outbox, async () => {
    const operation = await localDb.outbox.get(operationId);

    if (!operation) {
      return false;
    }

    await localDb.outbox.delete(operationId);

    return true;
  });
}
// ============================================
// Delete outbox operation
// ============================================

export async function deleteOutboxOperation(
  operationId: string,
): Promise<void> {
  await localDb.outbox.delete(operationId);
}

export async function archiveDiscardedOutboxOperation(operationId: string, tenantId: string, storeId: string): Promise<void> {
  await localDb.transaction("rw", localDb.outbox, localDb.discardedOutbox, async () => {
    const operation = await localDb.outbox.get(operationId);
    if (!operation || operation.status !== "CONFLICT" || operation.tenantId !== tenantId || operation.storeId !== storeId) {
      throw new Error("Conflict is no longer available to discard");
    }
    const archived: LocalDiscardedOutbox = { ...operation, discardedAt: Date.now() };
    await localDb.discardedOutbox.put(archived);
    await localDb.outbox.delete(operationId);
  });
}

// ============================================
// Clear outbox for tenant
// ============================================

export async function clearTenantOutbox(tenantId: string): Promise<number> {
  const operations = await localDb.outbox
    .where("tenantId")
    .equals(tenantId)
    .toArray();

  const ids = operations.map((operation) => operation.id);

  if (ids.length === 0) {
    return 0;
  }

  return localDb.outbox.bulkDelete(ids).then(() => ids.length);
}
