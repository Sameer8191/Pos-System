
import "server-only";

import { Queue } from "bullmq";
import { redis } from "../redis/connection";

// Central queue names
export const QUEUE_NAMES = {
  NOTIFICATIONS: "notifications",
  REPORTS: "reports",
  SYNC: "sync",
  MAINTENANCE: "maintenance",
} as const;

// Queue name type
export type QueueName =
  (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

// Common default job options
const defaultJobOptions = {
  attempts: 3,

  backoff: {
    type: "exponential" as const,
    delay: 1000,
  },

  removeOnComplete: {
    count: 1000,
  },

  removeOnFail: {
    count: 5000,
  },
};

// Notification queue
export const notificationQueue = new Queue(
  QUEUE_NAMES.NOTIFICATIONS,
  {
    connection: redis,
    defaultJobOptions,
  },
);

// Report queue
export const reportQueue = new Queue(
  QUEUE_NAMES.REPORTS,
  {
    connection: redis,
    defaultJobOptions,
  },
);

// Synchronization queue
export const syncQueue = new Queue(
  QUEUE_NAMES.SYNC,
  {
    connection: redis,
    defaultJobOptions,
  },
);

// Maintenance queue
export const maintenanceQueue = new Queue(
  QUEUE_NAMES.MAINTENANCE,
  {
    connection: redis,
    defaultJobOptions,
  },
);

// Graceful queue shutdown
export const closeQueues = async (): Promise<void> => {
  await Promise.all([
    notificationQueue.close(),
    reportQueue.close(),
    syncQueue.close(),
    maintenanceQueue.close(),
  ]);
};
