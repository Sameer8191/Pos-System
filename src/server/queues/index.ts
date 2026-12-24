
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

const queues = new Map<string, Queue>();
const getQueue = <T = unknown>(name: string): Queue<T> => {
  let queue = queues.get(name);
  if (!queue) {
    queue = new Queue<T>(name, { connection: getBullMQRedis(), defaultJobOptions });
    queues.set(name, queue);
  }
  return queue as Queue<T>;
};

export const notificationQueue = { add: (...args: Parameters<Queue<NotificationJobData>["add"]>) => getQueue<NotificationJobData>(QUEUE_NAMES.NOTIFICATIONS).add(...args) };
export const reportQueue = {
  add: (...args: Parameters<Queue<ReportJobData>["add"]>) => getQueue<ReportJobData>(QUEUE_NAMES.REPORTS).add(...args),
  getJob: (jobId: string) => getQueue<ReportJobData>(QUEUE_NAMES.REPORTS).getJob(jobId),
};
export const syncQueue = { add: (...args: Parameters<Queue["add"]>) => getQueue(QUEUE_NAMES.SYNC).add(...args) };
export const maintenanceQueue = { add: (...args: Parameters<Queue["add"]>) => getQueue(QUEUE_NAMES.MAINTENANCE).add(...args) };

// Graceful queue shutdown
export const closeQueues = async (): Promise<void> => {
  const activeQueues = [...queues.values()];
  queues.clear();
  await Promise.all(activeQueues.map((queue) => queue.close()));
};
