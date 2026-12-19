
import "server-only";

import { Queue } from "bullmq";
import { getBullMQRedis } from "../redis/connection";
import type { NotificationJobData, ReportJobData } from "./types";

export { WORKER_JOB_NAMES } from "./types";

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

const connection = getBullMQRedis();

// Notification queue
export const notificationQueue = new Queue<NotificationJobData>(
  QUEUE_NAMES.NOTIFICATIONS,
  {
    connection,
    defaultJobOptions,
  },
);

// Report queue
export const reportQueue = new Queue<ReportJobData>(
  QUEUE_NAMES.REPORTS,
  {
    connection,
    defaultJobOptions,
  },
);

// Synchronization queue
export const syncQueue = new Queue(
  QUEUE_NAMES.SYNC,
  {
    connection,
    defaultJobOptions,
  },
);

// Maintenance queue
export const maintenanceQueue = new Queue(
  QUEUE_NAMES.MAINTENANCE,
  {
    connection,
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
