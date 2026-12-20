
"use client";

// ============================================
// Types
// ============================================

export type NetworkStatus = "ONLINE" | "OFFLINE";

export type NetworkStatusListener = (
  status: NetworkStatus,
) => void;

// ============================================
// Get current network status
// ============================================

export function getNetworkStatus(): NetworkStatus {
  if (typeof navigator === "undefined") {
    return "OFFLINE";
  }

  return navigator.onLine ? "ONLINE" : "OFFLINE";
}

// ============================================
// Check if network is online
// ============================================

export function isOnline(): boolean {
  return getNetworkStatus() === "ONLINE";
}

// ============================================
// Check if network is offline
// ============================================

export function isOffline(): boolean {
  return getNetworkStatus() === "OFFLINE";
}

// ============================================
// Network status listener
// ============================================

export function subscribeToNetworkStatus(
  listener: NetworkStatusListener,
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  let previousStatus = getNetworkStatus();

  const handleOnline = () => {
    const currentStatus: NetworkStatus = "ONLINE";

    if (previousStatus === currentStatus) {
      return;
    }

    previousStatus = currentStatus;
    listener(currentStatus);
  };

  const handleOffline = () => {
    const currentStatus: NetworkStatus = "OFFLINE";

    if (previousStatus === currentStatus) {
      return;
    }

    previousStatus = currentStatus;
    listener(currentStatus);
  };

  window.addEventListener("online", handleOnline);
  window.addEventListener("offline", handleOffline);

  return () => {
    window.removeEventListener("online", handleOnline);
    window.removeEventListener("offline", handleOffline);
  };
}

// ============================================
// Wait until network becomes online
// ============================================

export function waitForOnline(): Promise<void> {
  if (isOnline()) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const unsubscribe = subscribeToNetworkStatus((status) => {
      if (status === "ONLINE") {
        unsubscribe();
        resolve();
      }
    });
  });
}
