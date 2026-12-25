import { after, NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createSale } from "@/src/server/services/sales/sale.service";
import { createSaleSchema } from "@/src/server/validators/sales/sale.schema";
import { parseJsonBody } from "@/src/server/utils/request";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { addNotificationJob } from "@/src/server/queues/producers";
import { WORKER_JOB_NAMES } from "@/src/server/queues";
import { logger } from "@/src/server/utils/logger";
import { enqueueLowStockAlerts } from "@/src/server/services/inventory/inventory.service";
import { enqueuePendingWebhookDeliveries } from "@/src/server/services/webhooks/webhook.service";
import { publishSSEEvent } from "@/src/server/realtime/bus";
import { SSE_EVENTS } from "@/src/server/realtime/sse-events";

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const rateLimitResponse = await rateLimiting(request);
    if (rateLimitResponse) return rateLimitResponse;
    const parsed = await parseJsonBody(request, createSaleSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    if (parsed.data.discount > 0) await requireStorePermission(parsed.data.storeId, "sales:discount");
    const sale = await createSale(parsed.data, user.organizationId, user.userId);
    after(async () => {
      try {
        await enqueuePendingWebhookDeliveries(user.organizationId);
      } catch (error) {
        logger.error({ err: error, saleId: sale.id }, "Could not enqueue webhook deliveries; worker recovery will retry");
      }
      if (sale.customerId && sale.status === "COMPLETED") {
        try {
          await addNotificationJob(
            WORKER_JOB_NAMES.SEND_RECEIPT,
            { tenantId: user.organizationId, storeId: sale.storeId, saleId: sale.id, channels: parsed.data.receiptChannels },
            { jobId: `receipt-${sale.id}` },
          );
        } catch (error) {
          logger.error({ err: error, saleId: sale.id }, "Could not enqueue receipt delivery");
        }
      }
      if (sale.status === "COMPLETED") {
        await enqueueLowStockAlerts(
          user.organizationId,
          sale.storeId,
          sale.items.map((item) => item.productId),
          sale.id,
        );
      }
      try {
        await publishSSEEvent(SSE_EVENTS.SALE_CREATED, {
          tenantId: user.organizationId,
          storeId: sale.storeId,
          payload: {
            saleId: sale.id,
            invoiceNumber: sale.invoiceNumber ?? sale.id,
            totalAmount: sale.total,
            createdAt: sale.createdAt.toISOString(),
          },
        });
      } catch (error) {
        logger.error({ err: error, saleId: sale.id }, "Could not publish sale event");
      }
    });
    return NextResponse.json({ success: true, message: "Sale completed", data: sale }, { status: 201 });
  } catch (error) {
    return errorHandler(error);
  }
};
