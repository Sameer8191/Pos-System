
// ============================================
// Types
// ============================================

export type LocalInvoiceStatus =
  | "PENDING_SYNC"
  | "SYNCED"
  | "SYNC_FAILED";

export interface LocalInvoice {
  localInvoiceId: string;

  localInvoiceReference: string;

  officialInvoiceNumber: string | null;

  tenantId: string;

  storeId: string;

  status: LocalInvoiceStatus;

  createdAt: Date;
  syncedAt: Date | null;
}

export interface CreateLocalInvoiceInput {
  tenantId: string;
  storeId: string;
}

export interface AssignOfficialInvoiceInput {
  officialInvoiceNumber: string;
  syncedAt?: Date;
}

// ============================================
// Constants
// ============================================

const LOCAL_INVOICE_PREFIX = "OFF";

// ============================================
// Generate Local Invoice ID
// ============================================

export function generateLocalInvoiceId(): string {
  if (
    typeof crypto === "undefined" ||
    typeof crypto.randomUUID !== "function"
  ) {
    throw new Error(
      "Secure UUID generation is not supported.",
    );
  }

  return crypto.randomUUID();
}

// ============================================
// Generate Local Invoice Reference
// ============================================

export function generateLocalInvoiceReference(): string {
  return `${LOCAL_INVOICE_PREFIX}-${generateLocalInvoiceId()}`;
}

// ============================================
// Create Local Invoice
// ============================================

export function createLocalInvoice(
  input: CreateLocalInvoiceInput,
): LocalInvoice {
  const tenantId = input.tenantId.trim();
  const storeId = input.storeId.trim();

  if (!tenantId || !storeId) {
    throw new Error(
      "Tenant ID and store ID are required.",
    );
  }

  const localInvoiceId = generateLocalInvoiceId();

  return {
    localInvoiceId,

    localInvoiceReference:
      `${LOCAL_INVOICE_PREFIX}-${localInvoiceId}`,

    officialInvoiceNumber: null,

    tenantId,

    storeId,

    status: "PENDING_SYNC",

    createdAt: new Date(),

    syncedAt: null,
  };
}

// ============================================
// Assign Official Invoice Number
// ============================================

export function assignOfficialInvoiceNumber(
  invoice: LocalInvoice,
  input: AssignOfficialInvoiceInput,
): LocalInvoice {
  if (invoice.status === "SYNCED") {
    throw new Error(
      "Official invoice number has already been assigned.",
    );
  }

  const officialInvoiceNumber =
    input.officialInvoiceNumber.trim();

  if (!officialInvoiceNumber) {
    throw new Error(
      "Official invoice number is required.",
    );
  }

  const syncedAt = input.syncedAt ?? new Date();

  if (Number.isNaN(syncedAt.getTime())) {
    throw new Error("Invalid synchronization date.");
  }

  return {
    ...invoice,

    officialInvoiceNumber,

    status: "SYNCED",

    syncedAt,
  };
}

// ============================================
// Mark Invoice Sync Failed
// ============================================

export function markLocalInvoiceSyncFailed(
  invoice: LocalInvoice,
): LocalInvoice {
  if (invoice.status === "SYNCED") {
    throw new Error(
      "A synchronized invoice cannot be marked as failed.",
    );
  }

  return {
    ...invoice,

    status: "SYNC_FAILED",
  };
}

// ============================================
// Check Invoice Sync Status
// ============================================

export function isLocalInvoicePending(
  invoice: LocalInvoice,
): boolean {
  return invoice.status === "PENDING_SYNC";
}

// ============================================
// Check Official Invoice Assignment
// ============================================

export function hasOfficialInvoiceNumber(
  invoice: LocalInvoice,
): boolean {
  return invoice.officialInvoiceNumber !== null;
}
