import "server-only";

import {
  createSyncIdempotencyKey,
  executeIdempotently,
  type SyncIdempotencyStore,
} from "./sync-idempotency";

import { detectConflict } from "./conflict/conflict-detector";

import {
  resolveConflict,
  type ConflictResolutionResult,
} from "./conflict/conflict-resolver";

import type { SyncEntityType } from "./conflict/conflict-strategy";

// ============================================
// Types
// ============================================

export type SyncOperationType = "CREATE" | "UPDATE" | "DELETE";

export type SyncBatchOperation = {
  id: string;

  tenantId: string;
  storeId: string | null;

  operation: SyncOperationType;

  entityType: SyncEntityType;
  entityId: string;

  payload: unknown;

  createdAt: number;

  clientVersion?: number | null;
  clientUpdatedAt?: number | null;
};

export type SyncServerState = {
  exists: boolean;

  version: number | null;
  updatedAt: number | null;
};

export type SyncOperationStatus =
  "SYNCED" | "SKIPPED" | "CONFLICT" | "MANUAL_REVIEW" | "PROCESSING" | "FAILED";

export type SyncBatchOperationResult = {
  operationId: string;

  entityType: SyncEntityType;
  entityId: string;

  status: SyncOperationStatus;

  resolution?: ConflictResolutionResult;

  message?: string;
};

export type SyncBatchResult = {
  success: boolean;

  tenantId: string;
  storeId: string | null;

  total: number;

  synced: number;
  skipped: number;
  conflicts: number;
  manualReview: number;
  processing: number;
  failed: number;

  results: SyncBatchOperationResult[];
};

// ============================================
// Dependencies
// ============================================

export type SyncBatchDependencies = {
  idempotencyStore: SyncIdempotencyStore;

  // Fetch the current server-side entity state.
  getServerState: (operation: SyncBatchOperation) => Promise<SyncServerState>;

  // Apply the client operation to the database.
  applyOperation: (operation: SyncBatchOperation) => Promise<void>;

  // Merge conflicting data using entity-specific rules.
  mergeOperation: (operation: SyncBatchOperation) => Promise<void>;

  // Persist a conflict for manual review.
  recordManualReview: (
    operation: SyncBatchOperation,
    resolution: ConflictResolutionResult,
  ) => Promise<void>;
};

export type ProcessSyncBatchInput = {
  tenantId: string;
  storeId: string | null;

  operations: SyncBatchOperation[];

  dependencies: SyncBatchDependencies;

  maxBatchSize?: number;
};

// ============================================
// Constants
// ============================================

const DEFAULT_MAX_BATCH_SIZE = 100;
const MAX_BATCH_SIZE = 500;

// ============================================
// Validation
// ============================================

function validateBatchInput(input: ProcessSyncBatchInput): void {
  if (!input.tenantId.trim()) {
    throw new Error("Tenant ID is required.");
  }

  if (input.storeId === "") {
    throw new Error("Store ID cannot be empty.");
  }

  if (!Array.isArray(input.operations)) {
    throw new Error("Operations must be an array.");
  }

  const maxBatchSize = input.maxBatchSize ?? DEFAULT_MAX_BATCH_SIZE;

  if (
    !Number.isInteger(maxBatchSize) ||
    maxBatchSize < 1 ||
    maxBatchSize > MAX_BATCH_SIZE
  ) {
    throw new Error(`Batch size must be between 1 and ${MAX_BATCH_SIZE}.`);
  }

  if (input.operations.length > maxBatchSize) {
    throw new Error(`Batch exceeds the maximum size of ${maxBatchSize}.`);
  }

  const operationIds = new Set<string>();

  for (const operation of input.operations) {
    if (!operation.id.trim()) {
      throw new Error("Operation ID is required.");
    }

    if (!operation.entityId.trim()) {
      throw new Error("Entity ID is required.");
    }

    if (operation.tenantId !== input.tenantId) {
      throw new Error("Batch contains an operation from another tenant.");
    }

    if (operation.storeId !== input.storeId) {
      throw new Error("Batch contains an operation from another store.");
    }

    if (operationIds.has(operation.id)) {
      throw new Error(`Duplicate operation ID: ${operation.id}`);
    }

    operationIds.add(operation.id);

    if (!Number.isSafeInteger(operation.createdAt) || operation.createdAt < 0) {
      throw new Error(
        `Invalid creation timestamp for operation ${operation.id}.`,
      );
    }
  }
}

// ============================================
// Process one operation
// ============================================

async function processSingleOperation(
  operation: SyncBatchOperation,
  dependencies: SyncBatchDependencies,
): Promise<SyncBatchOperationResult> {
  const {
    idempotencyStore,
    getServerState,
    applyOperation,
    mergeOperation,
    recordManualReview,
  } = dependencies;

  const idempotencyKey = createSyncIdempotencyKey(
    operation.tenantId,
    operation.id,
  );

  const idempotentResult = await executeIdempotently<SyncBatchOperationResult>(
    idempotencyStore,
    {
      tenantId: operation.tenantId,
      operationId: operation.id,
      idempotencyKey,
    },
    async () => {
      // 1. Get current server state.
      const serverState = await getServerState(operation);

      // 2. Detect conflicts.
      const conflict = detectConflict({
        entityType: operation.entityType,
        entityId: operation.entityId,

        clientVersion: operation.clientVersion,
        serverVersion: serverState.version,

        clientUpdatedAt: operation.clientUpdatedAt,
        serverUpdatedAt: serverState.updatedAt,

        serverRecordExists: serverState.exists,
      });

      // 3. Resolve the conflict.
      const resolution = resolveConflict({
        conflict,

        operationId: operation.id,
        operationType: operation.operation,

        clientVersion: operation.clientVersion,
        serverVersion: serverState.version,

        clientUpdatedAt: operation.clientUpdatedAt,
        serverUpdatedAt: serverState.updatedAt,
      });

      // 4. Execute the resolution.
      switch (resolution.action) {
        case "ACCEPT_CLIENT":
        case "APPEND": {
          await applyOperation(operation);

          return {
            operationId: operation.id,
            entityType: operation.entityType,
            entityId: operation.entityId,
            status: "SYNCED",
            resolution,
          };
        }

        case "ACCEPT_SERVER":
        case "SKIP": {
          return {
            operationId: operation.id,
            entityType: operation.entityType,
            entityId: operation.entityId,
            status: "SKIPPED",
            resolution,
            message: resolution.reason,
          };
        }

        case "MERGE": {
          await mergeOperation(operation);

          return {
            operationId: operation.id,
            entityType: operation.entityType,
            entityId: operation.entityId,
            status: "SYNCED",
            resolution,
          };
        }

        case "MANUAL_REVIEW": {
          await recordManualReview(operation, resolution);

          return {
            operationId: operation.id,
            entityType: operation.entityType,
            entityId: operation.entityId,
            status: "MANUAL_REVIEW",
            resolution,
            message: resolution.reason,
          };
        }

        default: {
          const exhaustiveCheck: never = resolution.action;

          throw new Error(`Unsupported resolution action: ${exhaustiveCheck}`);
        }
      }
    },
  );

  // 5. Handle idempotency result.
  switch (idempotentResult.status) {
    case "COMPLETED":
      return {
        ...idempotentResult.result,
        status: idempotentResult.duplicate
          ? "SKIPPED"
          : idempotentResult.result.status,
        message: idempotentResult.duplicate
          ? "Operation was already processed."
          : idempotentResult.result.message,
      };

    case "PROCESSING":
      return {
        operationId: operation.id,
        entityType: operation.entityType,
        entityId: operation.entityId,
        status: "PROCESSING",
        message: "Operation is already being processed.",
      };

    case "FAILED":
      return {
        operationId: operation.id,
        entityType: operation.entityType,
        entityId: operation.entityId,
        status: "FAILED",
        message: "Previous processing attempt failed.",
      };

    default: {
      const exhaustiveCheck: never = idempotentResult;

      throw new Error(`Unsupported idempotency result: ${exhaustiveCheck}`);
    }
  }
}

// ============================================
// Process sync batch
// ============================================

export async function processSyncBatch(
  input: ProcessSyncBatchInput,
): Promise<SyncBatchResult> {
  validateBatchInput(input);

  const { tenantId, storeId, operations, dependencies } = input;

  const results: SyncBatchOperationResult[] = [];

  // Process independently so one operation failure
  // does not prevent other operations from syncing.
  for (const operation of operations) {
    try {
      const result = await processSingleOperation(operation, dependencies);

      results.push(result);
    } catch (error) {
      results.push({
        operationId: operation.id,
        entityType: operation.entityType,
        entityId: operation.entityId,
        status: "FAILED",
        message:
          error instanceof Error
            ? error.message
            : "Unknown synchronization error.",
      });
    }
  }

  // ============================================
  // Calculate summary
  // ============================================

  const synced = results.filter((result) => result.status === "SYNCED").length;

  const skipped = results.filter(
    (result) => result.status === "SKIPPED",
  ).length;

  const conflicts = results.filter(
    (result) => result.resolution?.hasConflict === true,
  ).length;

  const manualReview = results.filter(
    (result) => result.status === "MANUAL_REVIEW",
  ).length;

  const processing = results.filter(
    (result) => result.status === "PROCESSING",
  ).length;

  const failed = results.filter((result) => result.status === "FAILED").length;

  return {
    success: failed === 0 && processing === 0,

    tenantId,
    storeId,

    total: operations.length,

    synced,
    skipped,
    conflicts,
    manualReview,
    processing,
    failed,

    results,
  };
}
