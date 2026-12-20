
"use client";

// ============================================
// Types
// ============================================

export type SyncLockMechanism = "WEB_LOCKS" | "MEMORY";

export type SyncLockResult<T> = {
  acquired: boolean;
  result?: T;
  mechanism: SyncLockMechanism | "UNAVAILABLE";
};

export type SyncLockOptions = {
  name?: string;
};

// ============================================
// Constants
// ============================================

const DEFAULT_LOCK_NAME = "pos-system-sync";

// ============================================
// Fallback lock
// ============================================

// Protects against concurrent execution within the same
// JavaScript context when Web Locks API is unavailable.

let fallbackLockAcquired = false;

// ============================================
// Check Web Locks support
// ============================================

export function isSyncLockSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    "locks" in navigator
  );
}

// ============================================
// Run with fallback lock
// ============================================

async function runWithFallbackLock<T>(
  callback: () => Promise<T>,
): Promise<SyncLockResult<T>> {
  if (fallbackLockAcquired) {
    return {
      acquired: false,
      mechanism: "MEMORY",
    };
  }

  fallbackLockAcquired = true;

  try {
    const result = await callback();

    return {
      acquired: true,
      result,
      mechanism: "MEMORY",
    };
  } finally {
    fallbackLockAcquired = false;
  }
}

// ============================================
// Run with synchronization lock
// ============================================

export async function runWithSyncLock<T>(
  callback: () => Promise<T>,
  options: SyncLockOptions = {},
): Promise<SyncLockResult<T>> {
  // Prevent execution outside the browser.
  if (typeof navigator === "undefined") {
    return {
      acquired: false,
      mechanism: "UNAVAILABLE",
    };
  }

  const lockName = options.name ?? DEFAULT_LOCK_NAME;

  // Use browser-wide Web Locks API when available.
  if (isSyncLockSupported()) {
    return navigator.locks.request(
      lockName,
      {
        mode: "exclusive",
        ifAvailable: true,
      },
      async (lock) => {
        if (!lock) {
          return {
            acquired: false,
            mechanism: "WEB_LOCKS",
          };
        }

        const result = await callback();

        return {
          acquired: true,
          result,
          mechanism: "WEB_LOCKS",
        };
      },
    );
  }

  // Fallback: protects only the current JavaScript context.
  return runWithFallbackLock(callback);
}
