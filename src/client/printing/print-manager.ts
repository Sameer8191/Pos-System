
// ============================================
// Imports
// ============================================

import type {
  ReceiptData,
  ReceiptPrinterConfig,
  PrintOptions,
  PrintResult,
  PrinterType,
} from "./print-types";

import { printReceipt } from "./receipt-printer";

// ============================================
// Default Configuration
// ============================================

const DEFAULT_CONFIG: ReceiptPrinterConfig = {
  type: "BROWSER",

  paperWidth: 80,

  showLogo: false,

  showGstin: true,

  showCustomerDetails: true,

  showTaxBreakdown: true,

  showBarcode: false,

  autoPrint: false,

  copies: 1,
};

// ============================================
// Print Manager
// ============================================

export class PrintManager {
  private config: ReceiptPrinterConfig;

  constructor(
    config: Partial<ReceiptPrinterConfig> = {},
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
    };
  }

  // ==========================================
  // Update Configuration
  // ==========================================

  updateConfig(
    config: Partial<ReceiptPrinterConfig>,
  ): void {
    this.config = {
      ...this.config,
      ...config,
    };
  }

  // ==========================================
  // Get Configuration
  // ==========================================

  getConfig(): ReceiptPrinterConfig {
    return { ...this.config };
  }

  // ==========================================
  // Print Receipt
  // ==========================================

  async print(
    receipt: ReceiptData,
    options: PrintOptions = {},
  ): Promise<PrintResult> {
    const printer: PrinterType =
      options.printer ?? this.config.type;

    const copies = options.copies ?? this.config.copies;

    try {
      this.validatePrintRequest(receipt, copies);

      if (printer !== "BROWSER") {
        throw new Error(
          `${printer} printing is not implemented yet.`,
        );
      }

      if (options.silent) {
        throw new Error(
          "Silent printing is not supported by the browser print API.",
        );
      }

      if (options.preview) {
        // Preview will be implemented separately.
        throw new Error(
          "Receipt preview is not implemented yet.",
        );
      }

      for (let index = 0; index < copies; index++) {
        printReceipt(receipt, this.config);
      }

      return {
        status: "SUCCESS",
        invoiceId: receipt.invoiceId,
        copiesPrinted: copies,
        printedAt: new Date(),
      };
    } catch (error) {
      return {
        status: "FAILED",
        invoiceId: receipt.invoiceId,
        copiesPrinted: 0,
        error:
          error instanceof Error
            ? error.message
            : "An unexpected printing error occurred.",
      };
    }
  }

  // ==========================================
  // Validate Print Request
  // ==========================================

  private validatePrintRequest(
    receipt: ReceiptData,
    copies: number,
  ): void {
    if (!receipt.invoiceId.trim()) {
      throw new Error("Invoice ID is required.");
    }

    if (!receipt.invoiceNumber.trim()) {
      throw new Error("Invoice number is required.");
    }

    if (!receipt.storeName.trim()) {
      throw new Error("Store name is required.");
    }

    if (!Array.isArray(receipt.items) || receipt.items.length === 0) {
      throw new Error("Receipt must contain at least one item.");
    }

    if (
      !Number.isInteger(copies) ||
      copies < 1 ||
      copies > 5
    ) {
      throw new Error("Copies must be between 1 and 5.");
    }

    if (
      this.config.paperWidth !== 58 &&
      this.config.paperWidth !== 80
    ) {
      throw new Error("Unsupported receipt paper width.");
    }
  }
}

// ============================================
// Default Print Manager
// ============================================

export const printManager = new PrintManager();
