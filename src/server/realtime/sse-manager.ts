import "server-only";

import { subscribeToSSEEvents } from "./bus";

import type { SSEEvent } from "./sse-events";

// ============================================
// Configuration
// ============================================

const HEARTBEAT_INTERVAL = 25_000;

const SSE_HEADERS = {
  "Content-Type": "text/event-stream",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
} as const;

// ============================================
// Types
// ============================================

export interface SSEConnectionContext {
  tenantId: string;
  storeId: string | null;
  userId: string;
  deviceId?: string;
}

interface SSEConnection {
  id: string;
  context: SSEConnectionContext;
  controller: ReadableStreamDefaultController<Uint8Array>;
  encoder: TextEncoder;
  heartbeat: ReturnType<typeof setInterval> | null;
  connectedAt: number;
}

export interface SSEManagerOptions {
  signal?: AbortSignal;
}

// ============================================
// Connection registry
// ============================================

const connections = new Map<string, SSEConnection>();

let unsubscribeBus: (() => void) | null = null;

let initializationPromise: Promise<void> | null = null;

let isShuttingDown = false;

// ============================================
// SSE message formatter
// ============================================

function formatSSEMessage(event: SSEEvent): string {
  return [
    `id: ${event.id}`,
    `event: ${event.type}`,
    `data: ${JSON.stringify(event)}`,
    "",
    "",
  ].join("\n");
}

// ============================================
// Tenant/store authorization
// ============================================

function canReceiveEvent(connection: SSEConnection, event: SSEEvent): boolean {
  if (connection.context.tenantId !== event.tenantId) {
    return false;
  }

  // Tenant-wide event
  if (event.storeId === null) {
    return true;
  }

  // Store-specific event
  return connection.context.storeId === event.storeId;
}

// ============================================
// Remove connection
// ============================================

function removeConnection(connectionId: string): void {
  const connection = connections.get(connectionId);

  if (!connection) {
    return;
  }

  if (connection.heartbeat !== null) {
    clearInterval(connection.heartbeat);
    connection.heartbeat = null;
  }

  connections.delete(connectionId);

  try {
    connection.controller.close();
  } catch {
    // Stream already closed.
  }

  releaseBusIfIdle();
}

// ============================================
// Redis subscription cleanup
// ============================================

function releaseBusIfIdle(): void {
  if (connections.size !== 0) {
    return;
  }

  if (initializationPromise) {
    return;
  }

  unsubscribeBus?.();
  unsubscribeBus = null;
}

// ============================================
// Send message
// ============================================

function sendToConnection(connection: SSEConnection, message: string): boolean {
  if (!connections.has(connection.id)) {
    return false;
  }

  try {
    connection.controller.enqueue(connection.encoder.encode(message));

    return true;
  } catch {
    removeConnection(connection.id);

    return false;
  }
}

// ============================================
// Broadcast event
// ============================================

function broadcastEvent(event: SSEEvent): void {
  if (isShuttingDown) {
    return;
  }

  const message = formatSSEMessage(event);

  for (const connection of connections.values()) {
    if (!canReceiveEvent(connection, event)) {
      continue;
    }

    sendToConnection(connection, message);
  }
}

// ============================================
// Initialize Redis subscription
// ============================================

async function initializeBus(): Promise<void> {
  if (isShuttingDown) {
    throw new Error("SSE manager is shutting down.");
  }

  if (unsubscribeBus) {
    return;
  }

  if (initializationPromise) {
    return initializationPromise;
  }

  initializationPromise = (async () => {
    const unsubscribe = await subscribeToSSEEvents(broadcastEvent);

    if (isShuttingDown || connections.size === 0) {
      unsubscribe();
      return;
    }

    unsubscribeBus = unsubscribe;
  })();

  try {
    await initializationPromise;
  } finally {
    initializationPromise = null;
    releaseBusIfIdle();
  }
}

// ============================================
// Create SSE response
// ============================================

export async function createSSEResponse(
  context: SSEConnectionContext,
  options: SSEManagerOptions = {},
): Promise<Response> {
  if (isShuttingDown) {
    return new Response("Realtime service unavailable.", {
      status: 503,
    });
  }

  if (!context.tenantId || !context.userId || options.signal?.aborted) {
    return new Response("Invalid SSE connection.", {
      status: 400,
    });
  }

  const connectionId = crypto.randomUUID();

  const encoder = new TextEncoder();

  let connection: SSEConnection | null = null;
  let isClosed = false;

  const cleanup = () => {
    if (isClosed) {
      return;
    }

    isClosed = true;

    if (connection) {
      removeConnection(connectionId);
    }
  };

  const abortHandler = () => {
    cleanup();
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const newConnection: SSEConnection = {
        id: connectionId,
        context,
        controller,
        encoder,
        heartbeat: null,
        connectedAt: Date.now(),
      };

      connection = newConnection;

      // Listen for browser disconnects.
      options.signal?.addEventListener("abort", abortHandler, { once: true });

      try {
        await initializeBus();

        // Connection may have closed while Redis
        // was initializing.
        if (isClosed || options.signal?.aborted || isShuttingDown) {
          cleanup();

          if (!isClosed) {
            cleanup();
          }

          return;
        }

        // Register only after Redis is ready.
        connections.set(connectionId, newConnection);

        // Start heartbeat only after registration.
        newConnection.heartbeat = setInterval(() => {
          sendToConnection(newConnection, ": heartbeat\n\n");
        }, HEARTBEAT_INTERVAL);

        // Initial SSE messages.
        sendToConnection(newConnection, "retry: 5000\n\n");

        sendToConnection(newConnection, ": connected\n\n");
      } catch (error) {
        cleanup();

        if (!isClosed) {
          isClosed = true;

          try {
            controller.error(error);
          } catch {
            // Stream already closed.
          }
        }
      }
    },

    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: SSE_HEADERS,
  });
}

// ============================================
// Connection statistics
// ============================================

export function getSSEConnectionCount(): number {
  return connections.size;
}

export function getSSEConnectionsByTenant(tenantId: string): number {
  let count = 0;

  for (const connection of connections.values()) {
    if (connection.context.tenantId === tenantId) {
      count++;
    }
  }

  return count;
}

export function getSSEConnectionsByStore(
  tenantId: string,
  storeId: string,
): number {
  let count = 0;

  for (const connection of connections.values()) {
    if (
      connection.context.tenantId === tenantId &&
      connection.context.storeId === storeId
    ) {
      count++;
    }
  }

  return count;
}

// ============================================
// Shutdown manager
// ============================================

export function closeSSEManager(): void {
  if (isShuttingDown) {
    return;
  }

  isShuttingDown = true;

  const connectionIds = Array.from(connections.keys());

  for (const connectionId of connectionIds) {
    removeConnection(connectionId);
  }

  unsubscribeBus?.();
  unsubscribeBus = null;
}
