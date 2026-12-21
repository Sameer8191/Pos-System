import "server-only";

import Redis, { type RedisOptions } from "ioredis";
import { logger } from "../utils/logger";

type RedisConnections = {
  cache?: Redis;
  bullMQ?: Redis;
};

const globalForRedis = globalThis as typeof globalThis & {
  redisConnections?: RedisConnections;
};

const getRedisUrl = (): string => {
  const url = process.env.REDIS_URL?.trim();
  if (!url) throw new Error("REDIS_URL is required");
  return url;
};

const attachRedisLogging = (client: Redis, role: string): Redis => {
  client.on("error", (error: Error) => {
    logger.error({ err: error, role }, "Redis connection error");
  });
  client.on("ready", () => {
    logger.info({ role }, "Redis connection ready");
  });
  client.on("reconnecting", (delay: number) => {
    logger.warn({ delay, role }, "Redis reconnecting");
  });
  return client;
};

/** Creates a Redis client for short, request-oriented cache operations. */
export const createCacheRedis = (): Redis =>
  attachRedisLogging(
    new Redis(getRedisUrl(), {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 10000,
      enableOfflineQueue: false,
      retryStrategy: (times) => Math.min(times * 500, 5000),
    }),
    "cache",
  );

/** Creates a Redis client with the retry behavior BullMQ requires. */
export const createBullMQRedis = (options: RedisOptions = {}): Redis =>
  attachRedisLogging(
    new Redis(getRedisUrl(), {
      ...options,
      lazyConnect: options.lazyConnect ?? true,
      maxRetriesPerRequest: null,
    }),
    "bullmq",
  );

/** Creates a dedicated connection for a Pub/Sub publisher or subscriber. */
export const createPubSubRedis = (options: RedisOptions = {}): Redis =>
  attachRedisLogging(
    new Redis(getRedisUrl(), {
      ...options,
      lazyConnect: options.lazyConnect ?? true,
      maxRetriesPerRequest: null,
    }),
    "pubsub",
  );

/** Returns the shared cache connection; use role-specific factories elsewhere. */
export const getCacheRedis = (): Redis => {
  const connections = (globalForRedis.redisConnections ??= {});
  connections.cache ??= createCacheRedis();
  return connections.cache;
};

/** Returns the shared BullMQ connection for this process. */
export const getBullMQRedis = (): Redis => {
  const connections = (globalForRedis.redisConnections ??= {});
  connections.bullMQ ??= createBullMQRedis();
  return connections.bullMQ;
};

// Existing cache and health-check call sites use this alias.
// Preserve the Redis instance API without connecting or creating a client on import.
export const redis = new Proxy({} as Redis, {
  get(_target, property) {
    const value = Reflect.get(getCacheRedis(), property);
    return typeof value === "function" ? value.bind(getCacheRedis()) : value;
  },
});

export const connectRedis = async (): Promise<void> => {
  if (redis.status === "wait") {
    await redis.connect();
  }
};
