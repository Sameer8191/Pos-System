
// ============================================
// Scanner Types
// ============================================

export type ScannerType =
  | "KEYBOARD"
  | "CAMERA"
  | "BLUETOOTH";

export type ScannerStatus =
  | "IDLE"
  | "INITIALIZING"
  | "READY"
  | "SCANNING"
  | "ERROR"
  | "STOPPED";

export type BarcodeFormat =
  | "EAN_13"
  | "EAN_8"
  | "UPC_A"
  | "UPC_E"
  | "CODE_128"
  | "CODE_39"
  | "ITF"
  | "QR_CODE"
  | "DATA_MATRIX"
  | "PDF_417"
  | "UNKNOWN";

// ============================================
// Barcode Scan Result
// ============================================

export interface BarcodeScanResult {
  barcode: string;

  format: BarcodeFormat;

  scannerType: ScannerType;

  scannedAt: Date;
}

// ============================================
// Scanner Configuration
// ============================================

export interface ScannerConfig {
  type: ScannerType;

  enabled: boolean;

  minLength: number;

  maxLength: number;

  scanTimeout: number;

  suffixKey: string;

  prefixKey?: string;

  preventDefault: boolean;

  duplicateDelay: number;
}

// ============================================
// Scanner Events
// ============================================

export interface ScannerCallbacks {
  onScan?: (result: BarcodeScanResult) => void;

  onError?: (error: Error) => void;

  onStatusChange?: (status: ScannerStatus) => void;
}

// ============================================
// Scanner Options
// ============================================

export interface ScannerOptions {
  type?: ScannerType;

  config?: Partial<ScannerConfig>;

  callbacks?: ScannerCallbacks;
}

// ============================================
// Scanner Result
// ============================================

export interface ScannerResult {
  success: boolean;

  status: ScannerStatus;

  scannerType: ScannerType;

  error?: string;
}

// ============================================
// Default Scanner Configuration
// ============================================

export const DEFAULT_SCANNER_CONFIG: ScannerConfig = {
  type: "KEYBOARD",

  enabled: true,

  minLength: 3,

  maxLength: 128,

  scanTimeout: 50,

  suffixKey: "Enter",

  preventDefault: true,

  duplicateDelay: 500,
};
