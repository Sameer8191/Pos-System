"use client";

import type { LocalOutbox } from "../db/local-db";

import {
  getPendingOutboxOperations,
  markOutboxOperationAsFailed,
  markOutboxOperationAsConflicted,
  markOutboxOperationAsProcessing,
  markOutboxOperationAsSynced,
} from "./outbox";

import { isOnline } from "./network-status";
import { runWithSyncLock } from "./sync-lock";

// ============================================
// Types
// ============================================

export type PushBatchResult = {
  acknowledgedIds: string[];
  results?: {
    operationId: string;
    status: "SYNCED" | "RETRYABLE" | "CONFLICT";
    code?: string;
    message?: string;
  }[];
  saleMappings?: { operationId: string; saleId: string; invoiceNumber: string | null }[];
};

export type PullChangesResult<T = unknown> = {
  changes: T[];
  nextCursor: string | null;
  hasMore: boolean;
};

export type SyncTransport<T = unknown> = {
  push: (operations: LocalOutbox[]) => Promise<PushBatchResult>;

  pull: (cursor: string | null) => Promise<PullChangesResult<T>>;
};

export type SyncEngineOptions<T = unknown> = {
  tenantId: string;
  storeId?: string | null;
  cursor?: string | null;

  batchSize?: number;
  maxBatchesPerRun?: number;

  transport: SyncTransport<T>;
  onOperationSynced?: (operation: LocalOutbox, response: PushBatchResult) => Promise<void>;

  applyChanges: (changes: T[]) => Promise<void>;

  saveCursor: (cursor: string | null) => Promise<void>;
};

export type SyncEngineResult = {
  success: boolean;
  skipped: boolean;

  pushed: number;
  pulled: number;
  failed: number;

  batches: number;

  cursor: string | null;
};

export type SyncStatus =
  "IDLE" | "SYNCING" | "COMPLETED" | "FAILED" | "OFFLINE";

// ============================================
// Constants
// ============================================

const DEFAULT_BATCH_SIZE = 50;
const MAX_BATCH_SIZE = 500;

const DEFAULT_MAX_BATCHES = 10;
const MAX_BATCHES = 100;

// ============================================
// Internal helpers
// ============================================

function normalizeBatchSize(size: number | undefined): number {
  return Math.min(Math.max(size ?? DEFAULT_BATCH_SIZE, 1), MAX_BATCH_SIZE);
}

function normalizeMaxBatches(value: number | undefined): number {
  return Math.min(Math.max(value ?? DEFAULT_MAX_BATCHES, 1), MAX_BATCHES);
}

// ============================================
// Push pending operations
// ============================================

async function pushPendingOperations<T>(options: SyncEngineOptions<T>): Promise<{
  pushed: number;
  failed: number;
  batches: number;
}> {
  const batchSize = normalizeBatchSize(options.batchSize);
  const maxBatches = normalizeMaxBatches(options.maxBatchesPerRun);

  let pushed = 0;
  let failed = 0;
  let batches = 0;

  for (let batchIndex = 0; batchIndex < maxBatches; batchIndex++) {
    if (!isOnline()) {
      break;
    }

    const pending = await getPendingOutboxOperations({
      limit: batchSize,
    });

    // Filter operations belonging to the active tenant/store.
    const operations = pending.filter(
      (operation) =>
        operation.tenantId === options.tenantId &&
        (options.storeId === undefined ||
          operation.storeId === options.storeId),
    );

    if (operations.length === 0) {
      break;
    }

    // Mark operations as processing before sending.
    const processingOperations: LocalOutbox[] = [];

    for (const operation of operations) {
      const acquired = await markOutboxOperationAsProcessing(operation.id);

      if (acquired) {
        processingOperations.push(operation);
      }
    }

    if (processingOperations.length === 0) {
      break;
    }

    batches++;

    try {
      const response = await options.transport.push(processingOperations);

      const acknowledgedIds = new Set(response.acknowledgedIds);
      const outcomes = new Map(response.results?.map((result) => [result.operationId, result]));

      // Process server acknowledgements.
      for (const operation of processingOperations) {
        if (acknowledgedIds.has(operation.id)) {
          await options.onOperationSynced?.(operation, response);
          const deleted = await markOutboxOperationAsSynced(operation.id);

          if (deleted) {
            pushed++;
          }
        } else {
          const outcome = outcomes.get(operation.id);
          if (outcome?.status === "CONFLICT") {
            await markOutboxOperationAsConflicted(operation.id, outcome.code ?? "SYNC_CONFLICT", outcome.message ?? "The server rejected this operation");
          } else {
            await markOutboxOperationAsFailed(operation.id);
          }
          failed++;
        }
      }
    } catch {
      // If the request fails, retry these operations later.
      for (const operation of processingOperations) {
        await markOutboxOperationAsFailed(operation.id);
        failed++;
      }

      // Stop pushing until the next sync attempt.
      break;
    }
  }

  return {
    pushed,
    failed,
    batches,
  };
}

// ============================================
// Pull server changes
// ============================================

async function pullServerChanges<T>(options: SyncEngineOptions<T>): Promise<{
  pulled: number;
  cursor: string | null;
}> {
  let cursor = options.cursor ?? null;
  let pulled = 0;

  const maxBatches = normalizeMaxBatches(options.maxBatchesPerRun);

  for (let batchIndex = 0; batchIndex < maxBatches; batchIndex++) {
    if (!isOnline()) {
      break;
    }

    const response = await options.transport.pull(cursor);

    // Apply changes before advancing the cursor.
    if (response.changes.length > 0) {
      await options.applyChanges(response.changes);
      pulled += response.changes.length;
    }

    // Persist the cursor only after successful application.
    await options.saveCursor(response.nextCursor);

    cursor = response.nextCursor;

    if (!response.hasMore) {
      break;
    }
  }

  return {
    pulled,
    cursor,
  };
}

// ============================================
// Run synchronization
// ============================================

export async function runSyncEngine<T>(
  options: SyncEngineOptions<T>,
): Promise<SyncEngineResult> {
  const initialResult: SyncEngineResult = {
    success: false,
    skipped: false,
    pushed: 0,
    pulled: 0,
    failed: 0,
    batches: 0,
    cursor: options.cursor ?? null,
  };

  // Check connectivity.
  if (!isOnline()) {
    return {
      ...initialResult,
      skipped: true,
    };
  }

  // Prevent simultaneous synchronization.
  const lockResult = await runWithSyncLock(async () => {
    if (!isOnline()) {
      return {
        ...initialResult,
        skipped: true,
      };
    }

    // Push local operations first.
    const pushResult = await pushPendingOperations(options);

    let pullResult = {
      pulled: 0,
      cursor: options.cursor ?? null,
    };

    // Pull changes only if the connection is still available.
    if (isOnline()) {
      pullResult = await pullServerChanges(options);
    }

    return {
      success: true,
      skipped: false,
      pushed: pushResult.pushed,
      pulled: pullResult.pulled,
      failed: pushResult.failed,
      batches: pushResult.batches,
      cursor: pullResult.cursor,
    };
  });

  if (!lockResult.acquired || !lockResult.result) {
    return {
      ...initialResult,
      skipped: true,
    };
  }

  return lockResult.result;
}
