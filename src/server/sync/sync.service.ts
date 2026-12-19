
import "server-only";

import {
  processSyncBatch,
  type SyncBatchDependencies,
  type SyncBatchOperation,
  type SyncBatchResult,
} from "./sync-batch";

// ============================================
// Types
// ============================================

// Authenticated user context.
// This must come from your server-side auth middleware,
// never directly from the client request body.

export type SyncUserContext = {
  userId: string;
  tenantId: string;
  storeId: string | null;
};

// Incoming synchronization request.

export type SyncRequestInput = {
  tenantId: string;
  storeId: string | null;
  operations: SyncBatchOperation[];
};

// ============================================
// Service dependencies
// ============================================

export type SyncServiceDependencies =
  SyncBatchDependencies & {
    // Verify that the authenticated user can
    // synchronize data for this tenant and store.
    assertAccess: (
      context: SyncUserContext,
      storeId: string | null,
    ) => Promise<void>;

    // Perform entity-specific validation.
    // This is where Zod schemas and business rules
    // should be applied.
    validateOperation: (
      operation: SyncBatchOperation,
      context: SyncUserContext,
    ) => Promise<void>;

    limits?: {
      maxBatchSize?: number;
      maxOperationPayloadBytes?: number;
    };
  };

// ============================================
// Constants
// ============================================

const DEFAULT_MAX_BATCH_SIZE = 100;
const MAX_BATCH_SIZE = 500;

const DEFAULT_MAX_OPERATION_PAYLOAD_BYTES =
  256 * 1024;

// ============================================
// Validate request context
// ============================================

function validateContext(
  context: SyncUserContext,
): void {
  if (!context.userId.trim()) {
    throw new Error("Authenticated user ID is required.");
  }

  if (!context.tenantId.trim()) {
    throw new Error("Authenticated tenant ID is required.");
  }

  if (context.storeId === "") {
    throw new Error("Authenticated store ID cannot be empty.");
  }
}

// ============================================
// Validate request input
// ============================================

function validateRequest(
  input: SyncRequestInput,
  context: SyncUserContext,
  maxBatchSize: number,
): void {
  if (input.tenantId !== context.tenantId) {
    throw new Error(
      "Synchronization tenant does not match the authenticated tenant.",
    );
  }

  if (input.storeId !== context.storeId) {
    throw new Error(
      "Synchronization store does not match the authenticated store.",
    );
  }

  if (!Array.isArray(input.operations)) {
    throw new Error("Operations must be an array.");
  }

  if (input.operations.length === 0) {
    throw new Error("At least one operation is required.");
  }

  if (input.operations.length > maxBatchSize) {
    throw new Error(
      `A maximum of ${maxBatchSize} operations is allowed per batch.`,
    );
  }
}

// ============================================
// Validate operation payload size
// ============================================

function validatePayloadSize(
  operation: SyncBatchOperation,
  maxPayloadBytes: number,
): void {
  let serializedPayload: string | undefined;

  try {
    serializedPayload = JSON.stringify(
      operation.payload,
    );
  } catch {
    throw new Error(
      `Payload for operation ${operation.id} is not serializable.`,
    );
  }

  if (serializedPayload === undefined) {
    throw new Error(
      `Payload for operation ${operation.id} is invalid.`,
    );
  }

  const payloadSize = Buffer.byteLength(
    serializedPayload,
    "utf8",
  );

  if (payloadSize > maxPayloadBytes) {
    throw new Error(
      `Payload for operation ${operation.id} exceeds the maximum allowed size.`,
    );
  }
}

// ============================================
// Validate operations
// ============================================

async function validateOperations(
  operations: SyncBatchOperation[],
  context: SyncUserContext,
  dependencies: SyncServiceDependencies,
  maxPayloadBytes: number,
): Promise<void> {
  for (const operation of operations) {
    // Do not trust tenant/store information
    // supplied by the offline device.
    if (operation.tenantId !== context.tenantId) {
      throw new Error(
        `Operation ${operation.id} belongs to another tenant.`,
      );
    }

    if (operation.storeId !== context.storeId) {
      throw new Error(
        `Operation ${operation.id} belongs to another store.`,
      );
    }

    validatePayloadSize(
      operation,
      maxPayloadBytes,
    );

    // Entity-specific Zod and business validation.
    await dependencies.validateOperation(
      operation,
      context,
    );
  }
}

// ============================================
// Synchronize operations
// ============================================

export async function syncOperations(
  context: SyncUserContext,
  input: SyncRequestInput,
  dependencies: SyncServiceDependencies,
): Promise<SyncBatchResult> {
  // 1. Validate authenticated context.
  validateContext(context);

  // 2. Determine server-controlled limits.
  const maxBatchSize =
    dependencies.limits?.maxBatchSize ??
    DEFAULT_MAX_BATCH_SIZE;

  const maxPayloadBytes =
    dependencies.limits?.maxOperationPayloadBytes ??
    DEFAULT_MAX_OPERATION_PAYLOAD_BYTES;

  if (
    !Number.isInteger(maxBatchSize) ||
    maxBatchSize < 1 ||
    maxBatchSize > MAX_BATCH_SIZE
  ) {
    throw new Error("Invalid synchronization batch limit.");
  }

  if (
    !Number.isSafeInteger(maxPayloadBytes) ||
    maxPayloadBytes < 1
  ) {
    throw new Error("Invalid operation payload size limit.");
  }

  // 3. Validate incoming request.
  validateRequest(
    input,
    context,
    maxBatchSize,
  );

  // 4. Verify tenant/store authorization.
  await dependencies.assertAccess(
    context,
    input.storeId,
  );

  // 5. Validate every operation.
  await validateOperations(
    input.operations,
    context,
    dependencies,
    maxPayloadBytes,
  );

  // 6. Process the batch.
  return processSyncBatch({
    tenantId: context.tenantId,
    storeId: context.storeId,

    operations: input.operations,

    maxBatchSize,

    dependencies,
  });
}
