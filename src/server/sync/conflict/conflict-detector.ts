
import "server-only";

import type {
  SyncEntityType,
  ConflictStrategy,
} from "./conflict-strategy";

import {
  getConflictStrategy,
} from "./conflict-strategy";

// ============================================
// Types
// ============================================

export type ConflictType =
  | "VERSION_MISMATCH"
  | "TIMESTAMP_MISMATCH"
  | "RECORD_NOT_FOUND"
  | "CONCURRENT_MODIFICATION"
  | "APPEND_ONLY_DUPLICATE";

export type ConflictSeverity =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type ConflictDetectionInput = {
  entityType: SyncEntityType;

  entityId: string;

  clientVersion?: number | null;
  serverVersion?: number | null;

  clientUpdatedAt?: number | null;
  serverUpdatedAt?: number | null;

  serverRecordExists: boolean;

  // Indicates whether the operation has already
  // been accepted by the server.
  operationAlreadyProcessed?: boolean;
};

export type DetectedConflict = {
  hasConflict: boolean;

  entityType: SyncEntityType;
  entityId: string;

  conflictType: ConflictType | null;
  severity: ConflictSeverity | null;

  strategy: ConflictStrategy;

  clientVersion: number | null;
  serverVersion: number | null;

  clientUpdatedAt: number | null;
  serverUpdatedAt: number | null;
};

// ============================================
// Helpers
// ============================================

function isValidVersion(
  version: number | null | undefined,
): version is number {
  return (
    typeof version === "number" &&
    Number.isSafeInteger(version) &&
    version >= 0
  );
}

function isValidTimestamp(
  timestamp: number | null | undefined,
): timestamp is number {
  return (
    typeof timestamp === "number" &&
    Number.isSafeInteger(timestamp) &&
    timestamp >= 0
  );
}

// ============================================
// Get conflict severity
// ============================================

function getConflictSeverity(
  type: ConflictType,
  entityType: SyncEntityType,
): ConflictSeverity {
  if (
    entityType === "PAYMENT" ||
    entityType === "SALE" ||
    entityType === "RETURN"
  ) {
    return "CRITICAL";
  }

  switch (type) {
    case "RECORD_NOT_FOUND":
      return "HIGH";

    case "VERSION_MISMATCH":
    case "CONCURRENT_MODIFICATION":
      return "MEDIUM";

    case "TIMESTAMP_MISMATCH":
      return "LOW";

    case "APPEND_ONLY_DUPLICATE":
      return "CRITICAL";

    default: {
      const exhaustiveCheck: never = type;
      return exhaustiveCheck;
    }
  }
}

// ============================================
// Build conflict result
// ============================================

function createConflict(
  input: ConflictDetectionInput,
  type: ConflictType,
  strategy: ConflictStrategy,
): DetectedConflict {
  return {
    hasConflict: true,

    entityType: input.entityType,
    entityId: input.entityId,

    conflictType: type,
    severity: getConflictSeverity(
      type,
      input.entityType,
    ),

    strategy,

    clientVersion: input.clientVersion ?? null,
    serverVersion: input.serverVersion ?? null,

    clientUpdatedAt: input.clientUpdatedAt ?? null,
    serverUpdatedAt: input.serverUpdatedAt ?? null,
  };
}

// ============================================
// No conflict result
// ============================================

function noConflict(
  input: ConflictDetectionInput,
  strategy: ConflictStrategy,
): DetectedConflict {
  return {
    hasConflict: false,

    entityType: input.entityType,
    entityId: input.entityId,

    conflictType: null,
    severity: null,

    strategy,

    clientVersion: input.clientVersion ?? null,
    serverVersion: input.serverVersion ?? null,

    clientUpdatedAt: input.clientUpdatedAt ?? null,
    serverUpdatedAt: input.serverUpdatedAt ?? null,
  };
}

// ============================================
// Validate detection input
// ============================================

function validateDetectionInput(
  input: ConflictDetectionInput,
): void {
  if (!input.entityId.trim()) {
    throw new Error("Entity ID is required.");
  }

  if (
    input.clientVersion !== undefined &&
    input.clientVersion !== null &&
    !isValidVersion(input.clientVersion)
  ) {
    throw new Error("Invalid client version.");
  }

  if (
    input.serverVersion !== undefined &&
    input.serverVersion !== null &&
    !isValidVersion(input.serverVersion)
  ) {
    throw new Error("Invalid server version.");
  }

  if (
    input.clientUpdatedAt !== undefined &&
    input.clientUpdatedAt !== null &&
    !isValidTimestamp(input.clientUpdatedAt)
  ) {
    throw new Error("Invalid client timestamp.");
  }

  if (
    input.serverUpdatedAt !== undefined &&
    input.serverUpdatedAt !== null &&
    !isValidTimestamp(input.serverUpdatedAt)
  ) {
    throw new Error("Invalid server timestamp.");
  }
}

// ============================================
// Detect conflict
// ============================================

export function detectConflict(
  input: ConflictDetectionInput,
): DetectedConflict {
  validateDetectionInput(input);

  const strategy = getConflictStrategy(
    input.entityType,
  );

  // Append-only operations must not be overwritten.
  if (strategy === "APPEND_ONLY") {
    if (input.operationAlreadyProcessed) {
      return createConflict(
        input,
        "APPEND_ONLY_DUPLICATE",
        strategy,
      );
    }

    return noConflict(input, strategy);
  }

  // A missing record may indicate deletion or an invalid
  // reference. The resolver must decide what happens.
  if (!input.serverRecordExists) {
    return createConflict(
      input,
      "RECORD_NOT_FOUND",
      strategy,
    );
  }

  // Prefer version comparison when both versions exist.
  if (
    isValidVersion(input.clientVersion) &&
    isValidVersion(input.serverVersion)
  ) {
    if (input.clientVersion !== input.serverVersion) {
      return createConflict(
        input,
        "VERSION_MISMATCH",
        strategy,
      );
    }
  }

  // Fall back to timestamp comparison.
  if (
    isValidTimestamp(input.clientUpdatedAt) &&
    isValidTimestamp(input.serverUpdatedAt)
  ) {
    if (
      input.clientUpdatedAt !== input.serverUpdatedAt
    ) {
      return createConflict(
        input,
        "TIMESTAMP_MISMATCH",
        strategy,
      );
    }
  }

  // If neither version nor timestamp is available,
  // the caller must not treat this as proof of safety.
  if (
    !isValidVersion(input.clientVersion) ||
    !isValidVersion(input.serverVersion)
  ) {
    if (
      !isValidTimestamp(input.clientUpdatedAt) ||
      !isValidTimestamp(input.serverUpdatedAt)
    ) {
      return createConflict(
        input,
        "CONCURRENT_MODIFICATION",
        strategy,
      );
    }
  }

  return noConflict(input, strategy);
}
