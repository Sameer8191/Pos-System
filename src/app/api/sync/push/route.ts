import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { createSale } from "@/src/server/services/sales/sale.service";
import { createSaleSchema } from "@/src/server/validators/sales/sale.schema";
import { adjustStock } from "@/src/server/services/inventory/inventory.service";
import { adjustStockSchema } from "@/src/server/validators/inventory/inventory.schema";
import { createPayment } from "@/src/server/services/sales/payment.service";
import { createPaymentSchema } from "@/src/server/validators/sales/payment.schema";
import { parseJsonBody } from "@/src/server/utils/request";
import { enqueuePendingWebhookDeliveries } from "@/src/server/services/webhooks/webhook.service";
import { enqueueLowStockAlerts } from "@/src/server/services/inventory/inventory.service";
import { addNotificationJob } from "@/src/server/queues/producers";
import { WORKER_JOB_NAMES } from "@/src/server/queues";
import { logger } from "@/src/server/utils/logger";

const operationSchema = z.strictObject({
  id: z.string().trim().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/),
  tenantId: z.cuid2(),
  storeId: z.cuid2(),
  operation: z.literal("CREATE"),
  entityType: z.enum(["SALE", "INVENTORY", "PAYMENT"]),
  entityId: z.string().trim().min(1).max(100),
  payload: z.unknown(),
  createdAt: z.number().int().nonnegative().refine((createdAt) => createdAt <= Date.now() + 5 * 60 * 1000, "Operation timestamp is too far in the future"),
});

const pushSchema = z.strictObject({
  storeId: z.cuid2(),
  operations: z.array(operationSchema).min(1).max(100),
});

export async function POST(request: NextRequest) {
  try {
    assertSafeOrigin(request);
    const contentLength = Number(request.headers.get("content-length") ?? 0);
    if (contentLength > 1_048_576) {
      return NextResponse.json({ success: false, message: "Sync batch is too large" }, { status: 413 });
    }
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, pushSchema);
    if (!parsed.ok) return parsed.response;

    const storeId = parsed.data.storeId;
    const session = await requireAuth();
    const operationIdCounts = new Map<string, number>();
    // Sales are created first so payment operations in the same batch can
    // resolve their temporary offline sale IDs to canonical server IDs.
    const orderedOperations = [...parsed.data.operations].sort(
      (left, right) => Number(right.entityType === "SALE") - Number(left.entityType === "SALE"),
    );
    for (const operation of orderedOperations) {
      operationIdCounts.set(operation.id, (operationIdCounts.get(operation.id) ?? 0) + 1);
    }
    const results: { operationId: string; status: "SYNCED" | "FAILED"; message?: string }[] = [];
    const saleMappings: { operationId: string; localSaleId: string; saleId: string; invoiceNumber: string | null }[] = [];
    const syncedSales: Awaited<ReturnType<typeof createSale>>[] = [];
    const syncedInventory: { storeId: string; productId: string; sourceId: string }[] = [];
    const canonicalSaleIds = new Map<string, string>();

    for (const operation of orderedOperations) {
      if ((operationIdCounts.get(operation.id) ?? 0) > 1) {
        results.push({ operationId: operation.id, status: "FAILED", message: "Duplicate operation ID in batch" });
        continue;
      }

      if (operation.tenantId !== session.organizationId || operation.storeId !== storeId) {
        results.push({ operationId: operation.id, status: "FAILED", message: "Operation scope does not match the authenticated request" });
        continue;
      }

      if (operation.entityType === "INVENTORY") {
        try {
          await requireStorePermission(storeId, "inventory:manage");
          const payload = typeof operation.payload === "object" && operation.payload !== null && !Array.isArray(operation.payload)
            ? operation.payload as Record<string, unknown>
            : {};
          const inventoryInput = adjustStockSchema.safeParse({
            ...payload,
            storeId,
            clientRef: operation.id,
            occurredAt: payload.occurredAt ?? new Date(operation.createdAt),
          });
          if (!inventoryInput.success || inventoryInput.data.productId !== operation.entityId) {
            results.push({ operationId: operation.id, status: "FAILED", message: "Invalid inventory operation" });
            continue;
          }
          const inventoryResult = await adjustStock(inventoryInput.data, session.organizationId, session.userId, { enqueueAlerts: false });
          if (!inventoryResult.duplicate) {
            syncedInventory.push({ storeId, productId: inventoryInput.data.productId, sourceId: inventoryResult.entries[0]?.id ?? operation.id });
          }
          results.push({ operationId: operation.id, status: "SYNCED" });
        } catch (error) {
          results.push({ operationId: operation.id, status: "FAILED", message: error instanceof Error ? error.message : "Inventory sync failed" });
        }
        continue;
      }

      if (operation.entityType === "PAYMENT") {
        try {
          await requireStorePermission(storeId, "sales:create");
          const payload = typeof operation.payload === "object" && operation.payload !== null && !Array.isArray(operation.payload)
            ? operation.payload as Record<string, unknown>
            : {};
          const requestedSaleId = typeof payload.saleId === "string" ? payload.saleId : "";
          const paymentInput = createPaymentSchema.safeParse({
            ...payload,
            saleId: canonicalSaleIds.get(requestedSaleId) ?? requestedSaleId,
            clientId: operation.id,
            storeId,
          });
          if (!paymentInput.success) {
            results.push({ operationId: operation.id, status: "FAILED", message: "Invalid payment payload" });
            continue;
          }
          await createPayment(paymentInput.data, session.organizationId, storeId, session.userId);
          results.push({ operationId: operation.id, status: "SYNCED" });
        } catch (error) {
          results.push({ operationId: operation.id, status: "FAILED", message: error instanceof Error ? error.message : "Payment sync failed" });
        }
        continue;
      }

      if (operation.entityId.length < 1 || operation.entityId.length > 100) {
        results.push({ operationId: operation.id, status: "FAILED", message: "Invalid sale entity ID" });
        continue;
      }

      const salePayload = typeof operation.payload === "object" && operation.payload !== null && !Array.isArray(operation.payload)
        ? operation.payload as Record<string, unknown>
        : {};
      try {
        await requireStorePermission(storeId, "sales:create");
        if (salePayload.discount && typeof salePayload.discount === "number" && salePayload.discount > 0) {
          await requireStorePermission(storeId, "sales:discount");
        }
      } catch (error) {
        results.push({ operationId: operation.id, status: "FAILED", message: error instanceof Error ? error.message : "Insufficient permission" });
        continue;
      }
      const saleInput = createSaleSchema.safeParse({
        ...salePayload,
        clientId: operation.id,
        storeId,
      });
      if (!saleInput.success) {
        results.push({ operationId: operation.id, status: "FAILED", message: "Invalid sale payload" });
        continue;
      }

      try {
        const sale = await createSale(saleInput.data, session.organizationId, session.userId);
        canonicalSaleIds.set(operation.entityId, sale.id);
        saleMappings.push({ operationId: operation.id, localSaleId: operation.entityId, saleId: sale.id, invoiceNumber: sale.invoiceNumber ?? null });
        syncedSales.push(sale);
        results.push({ operationId: operation.id, status: "SYNCED" });
      } catch (error) {
        results.push({
          operationId: operation.id,
          status: "FAILED",
          message: error instanceof Error ? error.message : "Sale sync failed",
        });
      }
    }

    const acknowledgedIds = results
      .filter((result) => result.status === "SYNCED")
      .map((result) => result.operationId);
    if (syncedSales.length > 0 || syncedInventory.length > 0) {
      after(async () => {
        if (syncedSales.length > 0 || syncedInventory.length > 0) {
          try {
            await enqueuePendingWebhookDeliveries(session.organizationId);
          } catch (error) {
            logger.error({ err: error, tenantId: session.organizationId }, "Could not enqueue offline sync webhook deliveries");
          }
        }
        for (const sale of syncedSales) {
          if (sale.status !== "COMPLETED") continue;
          if (sale.customerId) {
            try {
              await addNotificationJob(
                WORKER_JOB_NAMES.SEND_RECEIPT,
                { tenantId: session.organizationId, storeId: sale.storeId, saleId: sale.id, channels: ["EMAIL"] },
                { jobId: `receipt-${sale.id}` },
              );
            } catch (error) {
              logger.error({ err: error, saleId: sale.id }, "Could not enqueue offline sale receipt");
            }
          }
          await enqueueLowStockAlerts(
            session.organizationId,
            sale.storeId,
            sale.items.map((item) => item.productId),
            sale.id,
          );
        }
        for (const inventory of syncedInventory) {
          await enqueueLowStockAlerts(session.organizationId, inventory.storeId, [inventory.productId], inventory.sourceId);
        }
      });
    }
    return NextResponse.json({ success: results.every((result) => result.status === "SYNCED"), data: { acknowledgedIds, results, saleMappings } });
  } catch (error) { return errorHandler(error); }
}
