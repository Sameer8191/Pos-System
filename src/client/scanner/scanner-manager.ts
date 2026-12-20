
// ============================================
// Imports
// ============================================

import { BarcodeScanner } from "./barcode-scanner";

import type {
  ScannerConfig,
  ScannerCallbacks,
  ScannerOptions,
  ScannerResult,
  ScannerStatus,
  ScannerType,
} from "./scanner-types";

import {
  DEFAULT_SCANNER_CONFIG,
} from "./scanner-types";

// ============================================
// Scanner Manager
// ============================================

export class ScannerManager {
  private scanner: BarcodeScanner | null = null;

  private config: ScannerConfig;

  private callbacks: ScannerCallbacks;

  private activeType: ScannerType | null = null;

  constructor(options: ScannerOptions = {}) {
    this.config = {
      ...DEFAULT_SCANNER_CONFIG,
      ...options.config,
      ...(options.type ? { type: options.type } : {}),
    };

    this.callbacks = options.callbacks ?? {};
  }

  // ==========================================
  // Get Active Scanner Type
  // ==========================================

  getActiveType(): ScannerType | null {
    return this.activeType;
  }

  // ==========================================
  // Get Scanner Status
  // ==========================================

  getStatus(): ScannerStatus {
    return this.scanner?.getStatus() ?? "IDLE";
  }

  // ==========================================
  // Update Configuration
  // ==========================================

  updateConfig(
    config: Partial<ScannerConfig>,
  ): void {
    this.config = {
      ...this.config,
      ...config,
    };
  }

  // ==========================================
  // Update Callbacks
  // ==========================================

  updateCallbacks(
    callbacks: ScannerCallbacks,
  ): void {
    this.callbacks = {
      ...this.callbacks,
      ...callbacks,
    };
  }

  // ==========================================
  // Initialize Scanner
  // ==========================================

  async initialize(
    videoElement?: HTMLVideoElement,
  ): Promise<ScannerResult> {
    try {
      this.stop();

      if (!this.config.enabled) {
        return {
          success: false,
          status: "STOPPED",
          scannerType: this.config.type,
          error: "Scanner is disabled.",
        };
      }

      this.scanner = new BarcodeScanner(
        this.config,
        this.callbacks,
      );

      switch (this.config.type) {
        case "KEYBOARD":
        case "BLUETOOTH": {
          this.scanner.startKeyboardScanner();

          break;
        }

        case "CAMERA": {
          if (!videoElement) {
            throw new Error(
              "Video element is required for camera scanning.",
            );
          }

          await this.scanner.startCameraScanner(
            videoElement,
          );

          break;
        }

        default: {
          throw new Error(
            "Unsupported scanner type.",
          );
        }
      }

      this.activeType = this.config.type;

      return {
        success: true,
        status: this.scanner.getStatus(),
        scannerType: this.config.type,
      };
    } catch (error) {
      this.scanner?.stop();

      this.scanner = null;

      this.activeType = null;

      const message =
        error instanceof Error
          ? error.message
          : "Unable to initialize barcode scanner.";

      this.callbacks.onError?.(
        error instanceof Error
          ? error
          : new Error(message),
      );

      return {
        success: false,
        status: "ERROR",
        scannerType: this.config.type,
        error: message,
      };
    }
  }

  // ==========================================
  // Switch Scanner
  // ==========================================

  async switchScanner(
    type: ScannerType,
    videoElement?: HTMLVideoElement,
  ): Promise<ScannerResult> {
    this.config = {
      ...this.config,
      type,
    };

    return this.initialize(videoElement);
  }

  // ==========================================
  // Stop Scanner
  // ==========================================

  stop(): void {
    this.scanner?.stop();

    this.scanner = null;

    this.activeType = null;
  }

  // ==========================================
  // Check Scanner Availability
  // ==========================================

  isActive(): boolean {
    return this.scanner !== null &&
      this.activeType !== null;
  }
}

// ============================================
// Default Scanner Manager
// ============================================

export const scannerManager = new ScannerManager();
