
 // ============================================
 // Types
 // ============================================

export interface LocalStockSnapshot {
  tenantId: string;
  storeId: string;
  productId: string;

  // Last known stock quantity from the server.
  quantity: number;

  updatedAt: number;
}

export type LocalStockMovementType =
  | "IN"
  | "OUT"
  | "ADJUSTMENT";

export interface LocalStockMovement {
  operationId: string;

  tenantId: string;
  storeId: string;
  productId: string;

  type: LocalStockMovementType;

  // Always a positive quantity.
  quantity: number;

  // Used for adjustments to support both increases
  // and decreases.
  adjustmentDirection?: "IN" | "OUT";

  status: "PENDING_SYNC" | "SYNCING" | "SYNC_FAILED";

  createdAt: number;
}

export interface EstimatedStock {
  tenantId: string;
  storeId: string;
  productId: string;

  serverQuantity: number;
  pendingQuantity: number;
  estimatedQuantity: number;

  pendingMovements: number;

  lastUpdatedAt: number;
}

export interface CanSellStockResult {
  allowed: boolean;
  requestedQuantity: number;
  availableQuantity: number;
  remainingQuantity: number;
}

// ============================================
// Validation
// ============================================

function validateQuantity(
  quantity: number,
  fieldName: string,
): void {
  if (
    !Number.isFinite(quantity) ||
    quantity < 0
  ) {
    throw new Error(
      `${fieldName} must be a valid non-negative number.`,
    );
  }
}

// ============================================
// Calculate signed movement quantity
// ============================================

export function getSignedStockMovement(
  movement: LocalStockMovement,
): number {
  validateQuantity(
    movement.quantity,
    "Movement quantity",
  );

  switch (movement.type) {
    case "IN":
      return movement.quantity;

    case "OUT":
      return -movement.quantity;

    case "ADJUSTMENT": {
      if (!movement.adjustmentDirection) {
        throw new Error(
          "Adjustment direction is required.",
        );
      }

      return movement.adjustmentDirection === "IN"
        ? movement.quantity
        : -movement.quantity;
    }

    default:
      throw new Error(
        "Invalid stock movement type.",
      );
  }
}

// ============================================
// Calculate estimated stock
// ============================================

export function calculateEstimatedStock(
  snapshot: LocalStockSnapshot,
  movements: LocalStockMovement[],
): EstimatedStock {
  validateQuantity(
    snapshot.quantity,
    "Snapshot quantity",
  );

  let pendingQuantity = 0;
  let pendingMovements = 0;

  for (const movement of movements) {
    // Never mix stock from different tenants,
    // stores, or products.
    if (
      movement.tenantId !== snapshot.tenantId ||
      movement.storeId !== snapshot.storeId ||
      movement.productId !== snapshot.productId
    ) {
      continue;
    }

    // Already-synced movements should not be
    // applied again to the server snapshot.
    if (movement.status === undefined) {
      continue;
    }

    pendingQuantity += getSignedStockMovement(
      movement,
    );

    pendingMovements++;
  }

  const estimatedQuantity =
    snapshot.quantity + pendingQuantity;

  return {
    tenantId: snapshot.tenantId,
    storeId: snapshot.storeId,
    productId: snapshot.productId,

    serverQuantity: snapshot.quantity,
    pendingQuantity,
    estimatedQuantity,

    pendingMovements,

    lastUpdatedAt: snapshot.updatedAt,
  };
}

// ============================================
// Check whether a sale is possible
// ============================================

export function canSellFromEstimatedStock(
  estimatedStock: EstimatedStock,
  requestedQuantity: number,
): CanSellStockResult {
  validateQuantity(
    requestedQuantity,
    "Requested quantity",
  );

  if (requestedQuantity === 0) {
    throw new Error(
      "Requested quantity must be greater than zero.",
    );
  }

  const availableQuantity = Math.max(
    0,
    estimatedStock.estimatedQuantity,
  );

  const allowed =
    estimatedStock.estimatedQuantity >=
    requestedQuantity;

  return {
    allowed,
    requestedQuantity,
    availableQuantity,

    remainingQuantity: allowed
      ? estimatedStock.estimatedQuantity -
        requestedQuantity
      : availableQuantity,
  };
}

// ============================================
// Get available stock
// ============================================

export function getAvailableStock(
  estimatedStock: EstimatedStock,
): number {
  return Math.max(
    0,
    estimatedStock.estimatedQuantity,
  );
}

// ============================================
// Check low stock
// ============================================

export function isLocalStockLow(
  estimatedStock: EstimatedStock,
  minimumQuantity: number,
): boolean {
  validateQuantity(
    minimumQuantity,
    "Minimum quantity",
  );

  return (
    estimatedStock.estimatedQuantity <=
    minimumQuantity
  );
}
