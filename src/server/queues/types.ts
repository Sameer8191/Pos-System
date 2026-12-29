import "server-only";
export type SendReceiptJobData = { tenantId: string; storeId: string; saleId: string; channels: ("EMAIL" | "SMS" | "WHATSAPP")[] };
export type LowStockAlertJobData = { tenantId: string; storeId: string; productId: string };
export type WebhookRetryJobData = { tenantId: string; deliveryId: string };
export type StockSnapshotJobData = { tenantId: string; storeId: string; snapshotDate: string };
export type DailySummaryJobData = { tenantId: string; storeId: string; summaryDate: string };
export type GstExportJobData = { tenantId: string; storeId: string; fromDate: string; toDate: string; format: "JSON" | "CSV" | "XLSX"; requestId: string };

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
