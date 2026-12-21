import "server-only";
// ============================================
// Event names
// ============================================

export const SSE_EVENTS = {
  // Sales
  SALE_CREATED: "sale.created",
  SALE_UPDATED: "sale.updated",
  SALE_VOIDED: "sale.voided",

  // Inventory
  STOCK_UPDATED: "stock.updated",

  // Catalog
  PRODUCT_UPDATED: "product.updated",

  // Customers
  CUSTOMER_UPDATED: "customer.updated",

  // Shifts
  SHIFT_UPDATED: "shift.updated",

  // Payments
  PAYMENT_UPDATED: "payment.updated",

  // Notifications
  NOTIFICATION_CREATED: "notification.created",

  // Offline synchronization
  SYNC_COMPLETED: "sync.completed",
} as const;

// ============================================
// Event name type
// ============================================

export type SSEEventName = (typeof SSE_EVENTS)[keyof typeof SSE_EVENTS];

// ============================================
// Event payloads
// ============================================

export interface SSEEventPayloadMap {
  [SSE_EVENTS.SALE_CREATED]: {
    saleId: string;
    invoiceNumber: string;
    totalAmount: number;
    createdAt: string;
  };

  [SSE_EVENTS.SALE_UPDATED]: {
    saleId: string;
    updatedAt: string;
  };

  [SSE_EVENTS.SALE_VOIDED]: {
    saleId: string;
    reason?: string;
    voidedAt: string;
  };

  [SSE_EVENTS.STOCK_UPDATED]: {
    productId: string;
    storeProductId?: string;
    previousQuantity?: string;
    currentQuantity: string;
    updatedAt: string;
  };

  [SSE_EVENTS.PRODUCT_UPDATED]: {
    productId: string;
    updatedAt: string;
  };

  [SSE_EVENTS.CUSTOMER_UPDATED]: {
    customerId: string;
    updatedAt: string;
  };

  [SSE_EVENTS.SHIFT_UPDATED]: {
    shiftId: string;
    status: "OPEN" | "CLOSED";
    updatedAt: string;
  };

  [SSE_EVENTS.PAYMENT_UPDATED]: {
    paymentId: string;
    saleId: string;
    status: string;
    updatedAt: string;
  };

  [SSE_EVENTS.NOTIFICATION_CREATED]: {
    notificationId: string;
    type: string;
    title: string;
    message: string;
    createdAt: string;
  };

  [SSE_EVENTS.SYNC_COMPLETED]: {
    syncId: string;
    processedCount: number;
    failedCount: number;
    completedAt: string;
  };
}

// ============================================
// Event envelope
// ============================================

export interface SSEEvent<T extends SSEEventName = SSEEventName> {
  id: string;

  type: T;

  tenantId: string;

  storeId: string | null;

  payload: SSEEventPayloadMap[T];

  createdAt: string;
}

// ============================================
// Event input
// ============================================

export type PublishSSEEventInput<T extends SSEEventName = SSEEventName> = {
  tenantId: string;
  storeId?: string | null;
  payload: SSEEventPayloadMap[T];
};

// ============================================
// Event factory
// ============================================

export function createSSEEvent<T extends SSEEventName>(
  type: T,
  input: PublishSSEEventInput<T>,
): SSEEvent<T> {
  return {
    id: crypto.randomUUID(),

    type,

    tenantId: input.tenantId,

    storeId: input.storeId ?? null,

    payload: input.payload,

    createdAt: new Date().toISOString(),
  };
}
