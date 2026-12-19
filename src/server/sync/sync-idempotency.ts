
import "server-only";

// ============================================
// Types
// ============================================

export type SyncIdempotencyStatus =
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED";

export type SyncIdempotencyRecord<T = unknown> = {
  idempotencyKey: string;
  tenantId: string;
  operationId: string;
  status: SyncIdempotencyStatus;
  result: T | null;
  createdAt: number;
  updatedAt: number;
};

export type CreateSyncIdempotencyInput = {
  idempotencyKey: string;
  tenantId: string;
  operationId: string;
};

export type SyncIdempotencyStore = {
  find: (
    tenantId: string,
    idempotencyKey: string,
  ) => Promise<SyncIdempotencyRecord | null>;

  create: (
    input: CreateSyncIdempotencyInput,
  ) => Promise<void>;

  complete: (
    tenantId: string,
    idempotencyKey: string,
    result: unknown,
  ) => Promise<void>;

  fail: (
    tenantId: string,
    idempotencyKey: string,
  ) => Promise<void>;
};

export type ExecuteIdempotentlyResult<T> =
  | {
      status: "COMPLETED";
      result: T;
      duplicate: boolean;
    }
  | {
      status: "PROCESSING";
      duplicate: true;
    }
  | {
      status: "FAILED";
      duplicate: true;
    };

// ============================================
// Constants
// ============================================

const MAX_IDEMPOTENCY_KEY_LENGTH = 255;

// ============================================
// Validate idempotency key
// ============================================

export function validateIdempotencyKey(
  idempotencyKey: string,
): void {
  if (!idempotencyKey || !idempotencyKey.trim()) {
    throw new Error("Idempotency key is required.");
  }

  if (
    idempotencyKey.length > MAX_IDEMPOTENCY_KEY_LENGTH
  ) {
    throw new Error("Idempotency key is too long.");
  }
}

// ============================================
// Create scoped idempotency key
// ============================================

export function createSyncIdempotencyKey(
  tenantId: string,
  operationId: string,
): string {
  if (!tenantId || !operationId) {
    throw new Error(
      "Tenant ID and operation ID are required.",
    );
  }

  return `${tenantId}:${operationId}`;
}

// ============================================
// Check existing idempotency record
// ============================================

export async function findSyncIdempotencyRecord(
  store: SyncIdempotencyStore,
  tenantId: string,
  idempotencyKey: string,
): Promise<SyncIdempotencyRecord | null> {
  validateIdempotencyKey(idempotencyKey);

  if (!tenantId) {
    throw new Error("Tenant ID is required.");
  }

  return store.find(tenantId, idempotencyKey);
}

// ============================================
// Execute idempotently
// ============================================

export async function executeIdempotently<T>(
  store: SyncIdempotencyStore,
  input: CreateSyncIdempotencyInput,
  execute: () => Promise<T>,
): Promise<ExecuteIdempotentlyResult<T>> {
  validateIdempotencyKey(input.idempotencyKey);

  if (!input.tenantId || !input.operationId) {
    throw new Error(
      "Tenant ID and operation ID are required.",
    );
  }

  // Check for an existing operation.
  const existing = await store.find(
    input.tenantId,
    input.idempotencyKey,
  );

  if (existing) {
    if (existing.operationId !== input.operationId) {
      throw new Error(
        "Idempotency key does not match operation ID.",
      );
    }

    if (existing.status === "COMPLETED") {
      return {
        status: "COMPLETED",
        result: existing.result as T,
        duplicate: true,
      };
    }

    if (existing.status === "PROCESSING") {
      return {
        status: "PROCESSING",
        duplicate: true,
      };
    }

    return {
      status: "FAILED",
      duplicate: true,
    };
  }

  // Create a record before executing the operation.
  // The database must enforce a unique constraint on
  // (tenantId, idempotencyKey).
  await store.create(input);

  try {
    const result = await execute();

    // Persist successful result.
    await store.complete(
      input.tenantId,
      input.idempotencyKey,
      result,
    );

    return {
      status: "COMPLETED",
      result,
      duplicate: false,
    };
  } catch (error) {
    // Record failure without hiding the original error.
    try {
      await store.fail(
        input.tenantId,
        input.idempotencyKey,
      );
    } catch {
      // Persistence recovery must be handled separately.
    }

    throw error;
  }
}
