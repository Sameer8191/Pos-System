import "server-only";

import { redis } from "./connection";

export type RedisHealthResult = {
  status: "healthy" | "unhealthy";
  connectionStatus: string;
  latencyMs: number | null;
  checkedAt: string;
  message?: string;
};

// Get the current Redis connection status.
export const getRedisStatus = () => {
  return {
    status: redis.status,
    isReady: redis.status === "ready",
  };
};

// Check Redis availability.
export const checkRedisHealth = async (): Promise<RedisHealthResult> => {
  const checkedAt = new Date().toISOString();
  const connectionStatus = redis.status;

  // Don't attempt a ping when Redis isn't connected.
  if (connectionStatus !== "ready") {
    return {
      status: "unhealthy",
      connectionStatus,
      latencyMs: null,
      checkedAt,
      message: "Redis connection is not ready",
    };
  }

  const startTime = Date.now();

  try {
    const response = await redis.ping();

    const latencyMs = Date.now() - startTime;

    if (response !== "PONG") {
      return {
        status: "unhealthy",
        connectionStatus: redis.status,
        latencyMs,
        checkedAt,
        message: "Unexpected Redis ping response",
      };
    }

    return {
      status: "healthy",
      connectionStatus: redis.status,
      latencyMs,
      checkedAt,
    };
  } catch (error) {
    return {
      status: "unhealthy",
      connectionStatus: redis.status,
      latencyMs: Date.now() - startTime,
      checkedAt,
      message:
        error instanceof Error ? error.message : "Redis health check failed",
    };
  }
};
