import Redis from "ioredis";
import { logger } from "../utils/logger";

const globalForRedis = globalThis as unknown as {
  redis: Redis | undefined;
};

const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379";

globalForRedis.redis ??= new Redis(redisUrl, {
  lazyConnect: true,
  maxRetriesPerRequest: 1,
});

globalForRedis.redis.on("error", (error) => {
  logger.error({ err: error }, "Redis connection error");
});

export const redis = globalForRedis.redis;
