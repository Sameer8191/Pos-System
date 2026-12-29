import "server-only";
import { addNotificationJob } from "../../queues/producers";
import { WORKER_JOB_NAMES } from "../../queues";
import { enqueueLowStockAlerts } from "../inventory/inventory.service";
import { enqueuePendingWebhookDeliveries } from "../webhooks/webhook.service";
import { publishSSEEvent } from "../../realtime/bus";
import { SSE_EVENTS } from "../../realtime/sse-events";
import { logger } from "../../utils/logger";

type SaleAfterCreate = {
  id: string;
  storeId: string;
  customerId: string | null;
  status: string;
  invoiceNumber: string | null;
  total: number;
  createdAt: Date;
  items: { productId: string }[];
};

export type ReceiptChannel = "EMAIL" | "SMS" | "WHATSAPP";

/** Run the durable and best-effort work shared by online, resumed, and synced sales. */
export const runSaleAfterCreate = async (
  tenantId: string,
  sale: SaleAfterCreate,
  channels: ReceiptChannel[],
  source: "sale" | "resumed sale" | "offline sale",
  enqueueWebhooks = true,
) => {
  if (enqueueWebhooks) {
    try {
      await enqueuePendingWebhookDeliveries(tenantId);
    } catch (error) {
      logger.error({ err: error, saleId: sale.id }, `Could not enqueue ${source} webhook deliveries`);
    }
  }

  if (sale.status === "COMPLETED") {
    if (sale.customerId) {
      try {
        await addNotificationJob(
          WORKER_JOB_NAMES.SEND_RECEIPT,
          { tenantId, storeId: sale.storeId, saleId: sale.id, channels },
          { jobId: `receipt-${sale.id}` },
        );
      } catch (error) {
        logger.error({ err: error, saleId: sale.id }, `Could not enqueue ${source} receipt`);
      }
    }

    try {
      await enqueueLowStockAlerts(tenantId, sale.storeId, sale.items.map((item) => item.productId), sale.id);
    } catch (error) {
      logger.error({ err: error, saleId: sale.id }, `Could not enqueue ${source} low-stock alerts`);
    }
  }

  try {
    await publishSSEEvent(SSE_EVENTS.SALE_CREATED, {
      tenantId,
      storeId: sale.storeId,
      payload: {
        saleId: sale.id,
        invoiceNumber: sale.invoiceNumber ?? sale.id,
        totalAmount: sale.total,
        createdAt: sale.createdAt.toISOString(),
      },
    });
  } catch (error) {
    logger.error({ err: error, saleId: sale.id }, `Could not publish ${source} event`);
  }
};
