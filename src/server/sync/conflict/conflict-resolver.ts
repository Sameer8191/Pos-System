
import "server-only";

import {
  determineConflictResolution,
  getConflictStrategy,
  isAppendOnlyEntity,
  type ConflictResolutionDecision,
  type SyncEntityType,
} from "./conflict-strategy";

import type {
  DetectedConflict,
} from "./conflict-detector";

// ============================================
// Types
// ============================================

export type ConflictResolutionAction =
  | "ACCEPT_SERVER"
  | "ACCEPT_CLIENT"
  | "MERGE"
  | "MANUAL_REVIEW"
  | "APPEND"
  | "SKIP";

export type ConflictResolverInput = {
  conflict: DetectedConflict;

  // Operation details
  operationId: string;
  operationType: "CREATE" | "UPDATE" | "DELETE";

  // Optional metadata for resolution
  clientVersion?: number | null;
  serverVersion?: number | null;

  clientUpdatedAt?: number | null;
  serverUpdatedAt?: number | null;
};

export type ConflictResolutionResult = {
  resolved: boolean;
  hasConflict: boolean;

  entityType: SyncEntityType;
  entityId: string;

  operationId: string;

  action: ConflictResolutionAction;

  decision: ConflictResolutionDecision;

  strategy: ReturnType<typeof getConflictStrategy>;

  requiresManualReview: boolean;

  reason: string;
};

// ============================================
// Validate input
// ============================================

function validateInput(
  input: ConflictResolverInput,
): void {
  if (!input.operationId.trim()) {
    throw new Error("Operation ID is required.");
  }

  if (!input.conflict.entityId.trim()) {
    throw new Error("Entity ID is required.");
  }

  if (
    input.conflict.entityType === undefined
  ) {
    throw new Error("Entity type is required.");
  }
}

// ============================================
// Map decision to action
// ============================================

function mapDecisionToAction(
  decision: ConflictResolutionDecision,
): ConflictResolutionAction {
  switch (decision) {
    case "ACCEPT_SERVER":
      return "ACCEPT_SERVER";

    case "ACCEPT_CLIENT":
      return "ACCEPT_CLIENT";

    case "MERGE":
      return "MERGE";

    case "MANUAL_REVIEW":
      return "MANUAL_REVIEW";

    case "APPEND":
      return "APPEND";

    default: {
      const exhaustiveCheck: never = decision;
      return exhaustiveCheck;
    }
  }
}

// ============================================
// Build result
// ============================================

function buildResult(
  input: ConflictResolverInput,
  action: ConflictResolutionAction,
  decision: ConflictResolutionDecision,
  reason: string,
): ConflictResolutionResult {
  return {
    resolved:
      action !== "MANUAL_REVIEW",

    entityType: input.conflict.entityType,
    entityId: input.conflict.entityId,
    hasConflict: input.conflict.hasConflict,

    operationId: input.operationId,

    action,
    decision,

    strategy: input.conflict.strategy,

    requiresManualReview:
      action === "MANUAL_REVIEW",

    reason,
  };
}

// ============================================
// Resolve conflict
// ============================================

export function resolveConflict(
  input: ConflictResolverInput,
): ConflictResolutionResult {
  validateInput(input);

  const {
    conflict,
    operationType,
  } = input;

  const strategy = getConflictStrategy(
    conflict.entityType,
  );

  // Never overwrite an existing financial or
  // inventory record using normal update/delete sync.
  if (isAppendOnlyEntity(conflict.entityType)) {
    if (operationType !== "CREATE") {
      return buildResult(
        input,
        "MANUAL_REVIEW",
        "MANUAL_REVIEW",
        "Append-only entities cannot be updated or deleted through sync. Use a compensating operation instead.",
      );
    }

    if (
      conflict.conflictType === "APPEND_ONLY_DUPLICATE"
    ) {
      return buildResult(
        input,
        "SKIP",
        "APPEND",
        "This append-only operation has already been processed.",
      );
    }

    return buildResult(
      input,
      "APPEND",
      "APPEND",
      "Append the new immutable operation to the server ledger.",
    );
  }

  // No conflict: accept the incoming operation.
  if (!conflict.hasConflict) {
    return buildResult(
      input,
      "ACCEPT_CLIENT",
      "ACCEPT_CLIENT",
      "No conflict detected. The client operation can be applied.",
    );
  }

  // An update to a missing server record must not
  // automatically recreate the deleted record.
  if (
    conflict.conflictType === "RECORD_NOT_FOUND" &&
    operationType === "UPDATE"
  ) {
    return buildResult(
      input,
      "MANUAL_REVIEW",
      "MANUAL_REVIEW",
      "The server record does not exist. Automatic recreation is not allowed.",
    );
  }

  // An already-missing record can be treated as a
  // successful deletion.
  if (
    conflict.conflictType === "RECORD_NOT_FOUND" &&
    operationType === "DELETE"
  ) {
    return buildResult(
      input,
      "ACCEPT_SERVER",
      "ACCEPT_SERVER",
      "The record is already absent on the server.",
    );
  }

  // Apply configured conflict strategy.
  const decision = determineConflictResolution({
    entityType: conflict.entityType,
    strategy,

    clientVersion:
      input.clientVersion ??
      conflict.clientVersion ??
      undefined,

    serverVersion:
      input.serverVersion ??
      conflict.serverVersion ??
      undefined,

    clientUpdatedAt:
      input.clientUpdatedAt ??
      conflict.clientUpdatedAt ??
      undefined,

    serverUpdatedAt:
      input.serverUpdatedAt ??
      conflict.serverUpdatedAt ??
      undefined,
  });

  const action = mapDecisionToAction(decision);

  let reason: string;

  switch (action) {
    case "ACCEPT_SERVER":
      reason =
        "Server data takes priority over the incoming client operation.";
      break;

    case "ACCEPT_CLIENT":
      reason =
        "The incoming client operation takes priority.";
      break;

    case "MERGE":
      reason =
        "The conflicting records should be merged using entity-specific merge rules.";
      break;

    case "MANUAL_REVIEW":
      reason =
        "Automatic resolution is unsafe. Manual review is required.";
      break;

    case "APPEND":
      reason =
        "The operation must be appended without overwriting existing data.";
      break;

    case "SKIP":
      reason =
        "The operation does not need to be applied again.";
      break;
  }

  return buildResult(
    input,
    action,
    decision,
    reason,
  );
}
