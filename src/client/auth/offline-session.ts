export type OfflineSession = {
  userId: string;
  tenantId: string;
  storeId: string;

  userName: string;
  userEmail: string;

  permissions: string[];

  authenticatedAt: number;
  expiresAt: number;
};

const OFFLINE_SESSION_KEY = "pos:offline-session";

// Maximum offline session duration: 24 hours.
const MAX_OFFLINE_SESSION_DURATION = 24 * 60 * 60 * 1000;

/**
 * Save offline session metadata after successful online authentication.
 *
 * This is cached session metadata, not a replacement for
 * server-side authentication.
 */
export function saveOfflineSession(
  session: Omit<OfflineSession, "authenticatedAt" | "expiresAt">,
): OfflineSession {
  if (typeof window === "undefined") {
    throw new Error("Offline sessions are only available in the browser.");
  }

  const now = Date.now();

  const offlineSession: OfflineSession = {
    ...session,
    authenticatedAt: now,
    expiresAt: now + MAX_OFFLINE_SESSION_DURATION,
  };

  window.sessionStorage.setItem(
    OFFLINE_SESSION_KEY,
    JSON.stringify(offlineSession),
  );

  return offlineSession;
}

/**
 * Retrieve the cached offline session.
 *
 * Returns null when the session is missing, invalid, or expired.
 */
export function getOfflineSession(): OfflineSession | null {
  if (typeof window === "undefined") {
    return null;
  }

  const storedSession = window.sessionStorage.getItem(OFFLINE_SESSION_KEY);

  if (!storedSession) {
    return null;
  }

  try {
    const session = JSON.parse(storedSession) as OfflineSession;

    if (
      !session.userId ||
      !session.tenantId ||
      !session.storeId ||
      !Array.isArray(session.permissions) ||
      typeof session.authenticatedAt !== "number" ||
      typeof session.expiresAt !== "number"
    ) {
      clearOfflineSession();
      return null;
    }

    if (Date.now() >= session.expiresAt) {
      clearOfflineSession();
      return null;
    }

    return session;
  } catch {
    clearOfflineSession();
    return null;
  }
}

/**
 * Check whether a valid cached offline session exists.
 */
export function hasOfflineSession(): boolean {
  return getOfflineSession() !== null;
}

/**
 * Check whether the cached session grants a permission.
 */
export function hasOfflinePermission(permission: string): boolean {
  const session = getOfflineSession();

  if (!session) {
    return false;
  }

  return session.permissions.includes(permission);
}

/**
 * Clear cached offline session metadata.
 */
export function clearOfflineSession(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.sessionStorage.removeItem(OFFLINE_SESSION_KEY);
}

/**
 * Get the remaining offline session duration in milliseconds.
 */
export function getOfflineSessionRemainingTime(): number {
  const session = getOfflineSession();

  if (!session) {
    return 0;
  }

  return Math.max(0, session.expiresAt - Date.now());
}
