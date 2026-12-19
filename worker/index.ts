import "server-only";

import { Worker, type Job } from "bullmq";
import type Redis from "ioredis";

import { createBullMQRedis } from "@/src/server/redis/connection";
import { QUEUE_NAMES, WORKER_JOB_NAMES } from "@/src/server/queues";

export { WORKER_JOB_NAMES };

import {
  createSendReceiptProcessor,
  createLowStockAlertProcessor,
  createStockSnapshotProcessor,
  createDailySummaryProcessor,
  createGstExportProcessor,
  createWebhookRetryProcessor,
} from "./jobs";

import type {
  SendReceiptHandler,
  LowStockAlertHandler,
  StockSnapshotHandler,
  DailySummaryHandler,
  GstExportHandler,
  WebhookRetryHandler,
} from "./jobs";

// Worker dependencies
export type WorkerHandlers = {
  sendReceipt: SendReceiptHandler;
  lowStockAlert: LowStockAlertHandler;
  stockSnapshot: StockSnapshotHandler;
  dailySummary: DailySummaryHandler;
  gstExport: GstExportHandler;
  webhookRetry: WebhookRetryHandler;
};

// Worker instances
const workers: Worker[] = [];

// Dedicated Redis connections for workers
const workerConnections: Redis[] = [];

// Worker concurrency configuration
const WORKER_CONCURRENCY = {
  NOTIFICATIONS: 5,
  REPORTS: 2,
} as const;

// Create a dedicated Redis connection for each worker
const createWorkerConnection = (): Redis => {
  const connection = createBullMQRedis();

  workerConnections.push(connection);

  return connection;
};

// Register a worker
const registerWorker = (
  queueName: string,
  processor: (job: Job<unknown>) => Promise<unknown>,
  concurrency: number,
): Worker => {
  const worker = new Worker(queueName, processor, {
    connection: createWorkerConnection(),
    concurrency,
  });

  // Handle worker errors
  worker.on("error", (error) => {
    console.error(`[Worker: ${queueName}] Error:`, error);
  });

  worker.on("failed", (job, error) => {
    console.error(
      `[Worker: ${queueName}] Job ${job?.id ?? "unknown"} failed:`,
      error,
    );
  });

  workers.push(worker);

  return worker;
};

// Start all workers
export const startWorkers = (handlers: WorkerHandlers): Worker[] => {
  if (workers.length > 0) {
    throw new Error("Workers are already running.");
  }

  // Create job processors
  const sendReceiptProcessor = createSendReceiptProcessor(handlers.sendReceipt);

  const lowStockAlertProcessor = createLowStockAlertProcessor(
    handlers.lowStockAlert,
  );

  const stockSnapshotProcessor = createStockSnapshotProcessor(
    handlers.stockSnapshot,
  );

  const dailySummaryProcessor = createDailySummaryProcessor(
    handlers.dailySummary,
  );

  const gstExportProcessor = createGstExportProcessor(handlers.gstExport);

  const webhookRetryProcessor = createWebhookRetryProcessor(
    handlers.webhookRetry,
  );

  try {
    // Notifications worker
    registerWorker(
      QUEUE_NAMES.NOTIFICATIONS,
      async (job) => {
        switch (job.name) {
          case WORKER_JOB_NAMES.SEND_RECEIPT:
            return sendReceiptProcessor(
              job as Job<Parameters<SendReceiptHandler>[0]>,
            );

          case WORKER_JOB_NAMES.LOW_STOCK_ALERT:
            return lowStockAlertProcessor(
              job as Job<Parameters<LowStockAlertHandler>[0]>,
            );

          case WORKER_JOB_NAMES.WEBHOOK_RETRY:
            return webhookRetryProcessor(
              job as Job<Parameters<WebhookRetryHandler>[0]>,
            );

          default:
            throw new Error(`Unknown notification job: ${job.name}`);
        }
      },
      WORKER_CONCURRENCY.NOTIFICATIONS,
    );

    // Reports worker
    registerWorker(
      QUEUE_NAMES.REPORTS,
      async (job) => {
        switch (job.name) {
          case WORKER_JOB_NAMES.STOCK_SNAPSHOT:
            return stockSnapshotProcessor(
              job as Job<Parameters<StockSnapshotHandler>[0]>,
            );

          case WORKER_JOB_NAMES.DAILY_SUMMARY:
            return dailySummaryProcessor(
              job as Job<Parameters<DailySummaryHandler>[0]>,
            );

          case WORKER_JOB_NAMES.GST_EXPORT:
            return gstExportProcessor(
              job as Job<Parameters<GstExportHandler>[0]>,
            );

          default:
            throw new Error(`Unknown report job: ${job.name}`);
        }
      },
      WORKER_CONCURRENCY.REPORTS,
    );

    return [...workers];
  } catch (error) {
    // Clean up partially initialized workers
    void closeWorkers();

    throw error;
  }
};

// Gracefully stop all workers
export const closeWorkers = async (): Promise<void> => {
  const activeWorkers = [...workers];
  const activeConnections = [...workerConnections];

  workers.length = 0;
  workerConnections.length = 0;

  // Wait for active jobs to finish
  await Promise.allSettled(activeWorkers.map((worker) => worker.close()));

  // Close dedicated Redis connections
  await Promise.allSettled(
    activeConnections.map((connection) => connection.quit()),
  );
};

// Get registered workers
export const getWorkers = (): Worker[] => {
  return [...workers];
};
