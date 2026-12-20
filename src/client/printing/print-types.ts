// ============================================
// Printer Types
// ============================================

export type PrinterType = "BROWSER" | "THERMAL" | "PDF";

export type PrintStatus = "SUCCESS" | "FAILED" | "CANCELLED";

// ============================================
// Receipt Item
// ============================================

export interface ReceiptItem {
  productId: string;

  name: string;

  barcode?: string | null;

  quantity: number;

  unit: string;

  unitPrice: number;

  discountAmount: number;

  taxRate: number;

  taxAmount: number;

  totalAmount: number;
}

// ============================================
// Receipt Data
// ============================================

export interface ReceiptData {
  invoiceId: string;

  invoiceNumber: string;

  invoiceDate: Date | string;

  storeName: string;

  storeAddress?: string | null;

  storePhone?: string | null;

  storeGstin?: string | null;

  customerName?: string | null;

  customerPhone?: string | null;

  items: ReceiptItem[];

  subtotal: number;

  discountAmount: number;

  taxAmount: number;

  grandTotal: number;

  amountPaid: number;

  changeAmount: number;

  paymentMethods: {
    method: string;
    amount: number;
  }[];

  footerMessage?: string | null;
}

// ============================================
// Printer Configuration
// ============================================

export interface ReceiptPrinterConfig {
  type: PrinterType;

  paperWidth: 58 | 80;

  showLogo: boolean;

  showGstin: boolean;

  showCustomerDetails: boolean;

  showTaxBreakdown: boolean;

  showBarcode: boolean;

  autoPrint: boolean;

  copies: number;
}

// ============================================
// Print Options
// ============================================

export interface PrintOptions {
  printer?: PrinterType;

  copies?: number;

  silent?: boolean;

  preview?: boolean;
}

// ============================================
// Print Result
// ============================================

export interface PrintResult {
  status: PrintStatus;

  invoiceId: string;

  copiesPrinted: number;

  error?: string;

  printedAt?: Date;
}
