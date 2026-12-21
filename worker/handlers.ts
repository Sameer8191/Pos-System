import "server-only";

import { getReceipt } from "@/src/server/services/sales/receipt.service";
import { getSalesReport } from "@/src/server/reports/sales-report";
import { db } from "@/src/server/prisma/db";
import type { WorkerHandlers } from "./index";
import type {
  GstExportJobResult,
  StockSnapshotJobResult,
  WebhookRetryJobResult,
} from "./jobs";

const unavailable = (feature: string): never => {
  throw new Error(`${feature} is not configured; job was not marked successful`);
};

/** Default handlers for work the current schema and integrations can support. */
export const handlers: WorkerHandlers = {
  async sendReceipt({ saleId, tenantId, storeId }) {
    // Validate tenant/store scope before failing for missing delivery providers.
    await getReceipt(saleId, tenantId, storeId);
    unavailable("Receipt delivery provider (email/SMS/WhatsApp)");
  },

  async lowStockAlert({ tenantId, storeId, productId }): Promise<{
    productId: string;
    status: "ALERT_SENT" | "NOT_REQUIRED";
  }> {
    const balance = await db.orm.public.InventoryBalance.where({
      tenantId,
      storeId,
      productId,
    }).first();
    if (!balance || balance.reorderLevel === null) {
      return { productId, status: "NOT_REQUIRED" };
    }
    if (Number(balance.onHand) > Number(balance.reorderLevel)) {
      return { productId, status: "NOT_REQUIRED" };
    }
    return unavailable("Low-stock notification provider");
  },

  async stockSnapshot(): Promise<StockSnapshotJobResult> {
    return unavailable("Stock snapshot persistence (no snapshot model exists)");
  },

  async dailySummary({ tenantId, storeId, summaryDate }) {
    const from = new Date(`${summaryDate}T00:00:00.000Z`);
    const to = new Date(`${summaryDate}T23:59:59.999Z`);
    // Computing the report validates the requested scope and produces current data.
    // No daily-summary table exists, so this is intentionally not persisted.
    await getSalesReport(tenantId, { storeId, from, to });
    return { storeId, summaryDate, status: "GENERATED" };
  },

  async gstExport(): Promise<GstExportJobResult> {
    return unavailable("GST export storage/delivery (no export store exists)");
  },

  async webhookRetry(): Promise<WebhookRetryJobResult> {
    return unavailable("Webhook delivery persistence/retry service");
  },
};
