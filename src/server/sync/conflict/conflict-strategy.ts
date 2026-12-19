
import "server-only";

// ============================================
// Types
// ============================================

export type SyncEntityType =
  | "PRODUCT"
  | "CATEGORY"
  | "CUSTOMER"
  | "SUPPLIER"
  | "SETTING"
  | "INVENTORY"
  | "SALE"
  | "SALE_ITEM"
  | "PAYMENT"
  | "PURCHASE"
  | "RETURN"
  | "EXPENSE";

export type ConflictStrategy =
  | "SERVER_WINS"
  | "CLIENT_WINS"
  | "LATEST_WINS"
  | "MANUAL"
  | "MERGE"
  | "APPEND_ONLY";

export type ConflictResolutionContext = {
  entityType: SyncEntityType;
  strategy: ConflictStrategy;

  serverVersion?: number;
  clientVersion?: number;

  serverUpdatedAt?: number;
  clientUpdatedAt?: number;
};

export type ConflictResolutionDecision =
  | "ACCEPT_SERVER"
  | "ACCEPT_CLIENT"
  | "MERGE"
  | "MANUAL_REVIEW"
  | "APPEND";

// ============================================
// Entity conflict strategies
// ============================================

// These are conservative defaults.
// Actual authorization and business validation
// must happen in the conflict resolver.

export const CONFLICT_STRATEGIES: Record<
  SyncEntityType,
  ConflictStrategy
> = {
  // Catalog
  PRODUCT: "SERVER_WINS",
  CATEGORY: "SERVER_WINS",

  // Customer and supplier information
  CUSTOMER: "LATEST_WINS",
  SUPPLIER: "LATEST_WINS",

  // Configuration
  SETTING: "LATEST_WINS",

  // Financial and stock records
  INVENTORY: "APPEND_ONLY",
  SALE: "APPEND_ONLY",
  SALE_ITEM: "APPEND_ONLY",
  PAYMENT: "APPEND_ONLY",
  PURCHASE: "APPEND_ONLY",
  RETURN: "APPEND_ONLY",
  EXPENSE: "APPEND_ONLY",
};

// ============================================
// Get entity strategy
// ============================================

export function getConflictStrategy(
  entityType: SyncEntityType,
): ConflictStrategy {
  return CONFLICT_STRATEGIES[entityType];
}

// ============================================
// Resolve conflict decision
// ============================================

export function determineConflictResolution(
  context: ConflictResolutionContext,
): ConflictResolutionDecision {
  const {
    strategy,
    serverVersion,
    clientVersion,
    serverUpdatedAt,
    clientUpdatedAt,
  } = context;

  switch (strategy) {
    case "SERVER_WINS":
      return "ACCEPT_SERVER";

    case "CLIENT_WINS":
      return "ACCEPT_CLIENT";

    case "LATEST_WINS": {
      // Prefer version comparison when available.
      if (
        serverVersion !== undefined &&
        clientVersion !== undefined
      ) {
        if (serverVersion > clientVersion) {
          return "ACCEPT_SERVER";
        }

        if (clientVersion > serverVersion) {
          return "ACCEPT_CLIENT";
        }

        return "MANUAL_REVIEW";
      }

      // Fall back to timestamps.
      if (
        serverUpdatedAt !== undefined &&
        clientUpdatedAt !== undefined
      ) {
        if (serverUpdatedAt > clientUpdatedAt) {
          return "ACCEPT_SERVER";
        }

        if (clientUpdatedAt > serverUpdatedAt) {
          return "ACCEPT_CLIENT";
        }
      }

      // Never guess when ordering is uncertain.
      return "MANUAL_REVIEW";
    }

    case "MERGE":
      return "MERGE";

    case "APPEND_ONLY":
      return "APPEND";

    case "MANUAL":
      return "MANUAL_REVIEW";

    default: {
      const exhaustiveCheck: never = strategy;
      return exhaustiveCheck;
    }
  }
}

// ============================================
// Check if entity is append-only
// ============================================

export function isAppendOnlyEntity(
  entityType: SyncEntityType,
): boolean {
  return getConflictStrategy(entityType) === "APPEND_ONLY";
}

// ============================================
// Check if manual resolution is required
// ============================================

export function requiresManualResolution(
  entityType: SyncEntityType,
): boolean {
  return getConflictStrategy(entityType) === "MANUAL";
}
