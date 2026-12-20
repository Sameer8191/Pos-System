
// ============================================
// Imports
// ============================================

import {
  BrowserMultiFormatReader,
} from "@zxing/browser";

import type {
  BarcodeFormat,
  BarcodeScanResult,
  ScannerConfig,
  ScannerStatus,
  ScannerCallbacks,
} from "./scanner-types";

import {
  DEFAULT_SCANNER_CONFIG,
} from "./scanner-types";

// ============================================
// Barcode Scanner
// ============================================

export class BarcodeScanner {
  private config: ScannerConfig;

  private callbacks: ScannerCallbacks;

  private status: ScannerStatus = "IDLE";

  private buffer = "";

  private lastInputTime = 0;

  private lastScannedBarcode = "";

  private lastScannedTime = 0;

  private timeoutId: ReturnType<typeof setTimeout> | null = null;

  private reader: BrowserMultiFormatReader | null = null;

  private controls: { stop: () => void } | null = null;

  private keyboardHandler: ((event: KeyboardEvent) => void) | null = null;

  constructor(
    config: Partial<ScannerConfig> = {},
    callbacks: ScannerCallbacks = {},
  ) {
    this.config = {
      ...DEFAULT_SCANNER_CONFIG,
      ...config,
    };

    this.callbacks = callbacks;
  }

  // ==========================================
  // Get Status
  // ==========================================

  getStatus(): ScannerStatus {
    return this.status;
  }

  // ==========================================
  // Update Status
  // ==========================================

  private setStatus(status: ScannerStatus): void {
    this.status = status;

    this.callbacks.onStatusChange?.(status);
  }

  // ==========================================
  // Report Error
  // ==========================================

  private reportError(error: unknown): void {
    const normalizedError =
      error instanceof Error
        ? error
        : new Error("Barcode scanner error.");

    this.setStatus("ERROR");

    this.callbacks.onError?.(normalizedError);
  }

  // ==========================================
  // Validate Barcode
  // ==========================================

  private isValidBarcode(barcode: string): boolean {
    return (
      barcode.length >= this.config.minLength &&
      barcode.length <= this.config.maxLength
    );
  }

  // ==========================================
  // Duplicate Scan Protection
  // ==========================================

  private isDuplicate(barcode: string): boolean {
    const now = Date.now();

    const isDuplicate =
      barcode === this.lastScannedBarcode &&
      now - this.lastScannedTime < this.config.duplicateDelay;

    if (isDuplicate) {
      return true;
    }

    this.lastScannedBarcode = barcode;

    this.lastScannedTime = now;

    return false;
  }

  // ==========================================
  // Normalize Barcode Format
  // ==========================================

  private normalizeFormat(
    format: string,
  ): BarcodeFormat {
    const formats: Record<string, BarcodeFormat> = {
      EAN_13: "EAN_13",
      EAN_8: "EAN_8",
      UPC_A: "UPC_A",
      UPC_E: "UPC_E",
      CODE_128: "CODE_128",
      CODE_39: "CODE_39",
      ITF: "ITF",
      QR_CODE: "QR_CODE",
      DATA_MATRIX: "DATA_MATRIX",
      PDF_417: "PDF_417",
    };

    return formats[format] ?? "UNKNOWN";
  }

  // ==========================================
  // Emit Scan Result
  // ==========================================

  private emitScan(
    barcode: string,
    scannerType: "KEYBOARD" | "CAMERA" | "BLUETOOTH",
    format: BarcodeFormat = "UNKNOWN",
  ): void {
    const normalizedBarcode = barcode.trim();

    if (!this.isValidBarcode(normalizedBarcode)) {
      return;
    }

    if (this.isDuplicate(normalizedBarcode)) {
      return;
    }

    const result: BarcodeScanResult = {
      barcode: normalizedBarcode,
      format,
      scannerType,
      scannedAt: new Date(),
    };

    this.callbacks.onScan?.(result);
  }

  // ==========================================
  // Start Keyboard Scanner
  // ==========================================

  startKeyboardScanner(): void {
    if (typeof window === "undefined") {
      throw new Error(
        "Keyboard scanner is only available in the browser.",
      );
    }

    if (this.keyboardHandler) {
      return;
    }

    this.setStatus("INITIALIZING");

    this.keyboardHandler = (event: KeyboardEvent) => {
      if (!this.config.enabled) {
        return;
      }

      const now = Date.now();

      if (
        this.lastInputTime > 0 &&
        now - this.lastInputTime > this.config.scanTimeout
      ) {
        this.buffer = "";
      }

      this.lastInputTime = now;

      if (event.key === this.config.suffixKey) {
        if (this.config.preventDefault) {
          event.preventDefault();
        }

        const barcode = this.buffer;

        this.buffer = "";

        if (barcode.length > 0) {
          this.emitScan(barcode, "KEYBOARD");
        }

        this.setStatus("READY");

        return;
      }

      if (
        event.key === this.config.prefixKey
      ) {
        this.buffer = "";

        return;
      }

      if (event.key.length !== 1) {
        return;
      }

      if (this.buffer.length >= this.config.maxLength) {
        this.buffer = "";

        return;
      }

      this.buffer += event.key;

      this.setStatus("SCANNING");

      if (this.timeoutId) {
        clearTimeout(this.timeoutId);
      }

      this.timeoutId = setTimeout(() => {
        this.buffer = "";

        this.setStatus("READY");
      }, this.config.scanTimeout);
    };

    window.addEventListener(
      "keydown",
      this.keyboardHandler,
    );

    this.setStatus("READY");
  }

  // ==========================================
  // Start Camera Scanner
  // ==========================================

  async startCameraScanner(
    videoElement: HTMLVideoElement,
  ): Promise<void> {
    if (typeof window === "undefined") {
      throw new Error(
        "Camera scanner is only available in the browser.",
      );
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        "Camera access is not supported by this browser.",
      );
    }

    if (this.controls) {
      return;
    }

    this.setStatus("INITIALIZING");

    try {
      this.reader = new BrowserMultiFormatReader();

      this.controls =
        await this.reader.decodeFromVideoDevice(
          undefined,
          videoElement,
          (result, error) => {
            if (result) {
              const barcode = result.getText();

              const format = this.normalizeFormat(
                result.getBarcodeFormat().toString(),
              );

              this.emitScan(
                barcode,
                "CAMERA",
                format,
              );

              this.setStatus("READY");

              return;
            }

            // NotFoundException is normal while the
            // camera is searching for a barcode.
            if (
              error &&
              error.name !== "NotFoundException"
            ) {
              this.reportError(error);
            }
          },
        );

      this.setStatus("READY");
    } catch (error) {
      this.controls?.stop();

      this.controls = null;

      this.reader = null;

      this.reportError(error);

      throw error;
    }
  }

  // ==========================================
  // Stop Scanner
  // ==========================================

  stop(): void {
    if (
      typeof window !== "undefined" &&
      this.keyboardHandler
    ) {
      window.removeEventListener(
        "keydown",
        this.keyboardHandler,
      );
    }

    this.keyboardHandler = null;

    if (this.timeoutId) {
      clearTimeout(this.timeoutId);

      this.timeoutId = null;
    }

    this.controls?.stop();

    this.controls = null;

    this.reader = null;

    this.buffer = "";

    this.lastInputTime = 0;

    this.setStatus("STOPPED");
  }
}
