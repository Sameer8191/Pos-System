import type {
  DailySummaryJobData,
  GstExportJobData,
  LowStockAlertJobData,
  SendReceiptJobData,
  StockSnapshotJobData,
  WebhookRetryJobData,
} from "@/worker/jobs";

export const WORKER_JOB_NAMES = {
  SEND_RECEIPT: "send-receipt",
  LOW_STOCK_ALERT: "low-stock-alert",
  STOCK_SNAPSHOT: "stock-snapshot",
  DAILY_SUMMARY: "daily-summary",
  GST_EXPORT: "gst-export",
  WEBHOOK_RETRY: "webhook-retry",
} as const;

export type NotificationJobs = {
  [WORKER_JOB_NAMES.SEND_RECEIPT]: SendReceiptJobData;
  [WORKER_JOB_NAMES.LOW_STOCK_ALERT]: LowStockAlertJobData;
  [WORKER_JOB_NAMES.WEBHOOK_RETRY]: WebhookRetryJobData;
};

export type ReportJobs = {
  [WORKER_JOB_NAMES.STOCK_SNAPSHOT]: StockSnapshotJobData;
  [WORKER_JOB_NAMES.DAILY_SUMMARY]: DailySummaryJobData;
  [WORKER_JOB_NAMES.GST_EXPORT]: GstExportJobData;
};

export type NotificationJobName = keyof NotificationJobs;
export type ReportJobName = keyof ReportJobs;

export type NotificationJobData = NotificationJobs[NotificationJobName];
export type ReportJobData = ReportJobs[ReportJobName];
