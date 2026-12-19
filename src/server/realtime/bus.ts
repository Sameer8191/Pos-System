import "server-only";

import type Redis from "ioredis";

import { redis } from "../redis/connection";

import {
  createSSEEvent,
  SSE_EVENTS,
  type PublishSSEEventInput,
  type SSEEvent,
  type SSEEventName,
} from "./sse-events";

// ============================================
// Redis configuration
// ============================================

const REALTIME_CHANNEL = "pos:realtime:events";

// ============================================
// Redis connections
// ============================================

let publisher: Redis | null = null;
let subscriber: Redis | null = null;

// ============================================
// Event listeners
// ============================================

type SSEEventListener = (event: SSEEvent) => void;

const listeners = new Set<SSEEventListener>();

// ============================================
// Connection helpers
// ============================================

function getPublisher(): Redis {
  publisher ??= redis.duplicate();

  return publisher;
}

function getSubscriber(): Redis {
  subscriber ??= redis.duplicate();

  return subscriber;
}

// ============================================
// Validate incoming event
// ============================================

function isSSEEvent(value: unknown): value is SSEEvent {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const event = value as Record<string, unknown>;

  return (
    typeof event.id === "string" &&
    typeof event.type === "string" &&
    Object.values(SSE_EVENTS).includes(event.type as SSEEventName) &&
    typeof event.tenantId === "string" &&
    (typeof event.storeId === "string" || event.storeId === null) &&
    typeof event.payload === "object" &&
    event.payload !== null &&
    !Array.isArray(event.payload) &&
    typeof event.createdAt === "string"
  );
}

// ============================================
// Publish event
// ============================================

export async function publishSSEEvent<T extends SSEEventName>(
  type: T,
  input: PublishSSEEventInput<T>,
): Promise<SSEEvent<T>> {
  const event = createSSEEvent(type, input);

  const client = getPublisher();

  await client.publish(REALTIME_CHANNEL, JSON.stringify(event));

  return event;
}

// ============================================
// Subscribe to realtime events
// ============================================

export async function subscribeToSSEEvents(
  listener: SSEEventListener,
): Promise<() => void> {
  const client = getSubscriber();

  // Register listener
  listeners.add(listener);

  try {
    // Subscribe only once per Redis connection
    if (client.status === "wait") {
      await client.connect();
    }

    if (client.status === "ready") {
      await client.subscribe(REALTIME_CHANNEL);
    }

    if (client.status !== "ready") {
      throw new Error("Redis subscriber is not ready.");
    }

    // Register message handler only once
    if (listeners.size === 1) {
      client.on("message", handleRedisMessage);
    }
  } catch (error) {
    listeners.delete(listener);

    throw error;
  }

  // Return unsubscribe function
  return () => {
    listeners.delete(listener);
  };
}

// ============================================
// Handle incoming Redis messages
// ============================================

function handleRedisMessage(channel: string, message: string): void {
  if (channel !== REALTIME_CHANNEL) {
    return;
  }

  try {
    const parsed: unknown = JSON.parse(message);

    if (!isSSEEvent(parsed)) {
      return;
    }

    for (const listener of listeners) {
      try {
        listener(parsed);
      } catch (error) {
        console.error("[Realtime] Event listener failed:", error);
      }
    }
  } catch (error) {
    console.error("[Realtime] Failed to parse Redis message:", error);
  }
}

// ============================================
// Close realtime connections
// ============================================

export async function closeRealtimeBus(): Promise<void> {
  listeners.clear();

  const connections = [publisher, subscriber];

  publisher = null;
  subscriber = null;

  await Promise.all(
    connections.map(async (client) => {
      if (client && client.status !== "end") {
        await client.quit();
      }
    }),
  );
}
