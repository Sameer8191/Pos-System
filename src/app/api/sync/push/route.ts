import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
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

const operationSchema = z.strictObject({
  id: z.string().trim().min(1).max(100),
  tenantId: z.cuid2(),
  storeId: z.cuid2(),
  operation: z.literal("CREATE"),
  entityType: z.enum(["SALE", "INVENTORY", "PAYMENT"]),
  entityId: z.string().trim().min(1).max(100),
  payload: z.unknown(),
  createdAt: z.number().int().nonnegative(),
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
    const user = await requireStorePermission(storeId, "sales:create");
    const operationIds = new Set<string>();
    const results: { operationId: string; status: "SYNCED" | "FAILED"; message?: string }[] = [];
    const saleMappings: { operationId: string; saleId: string; invoiceNumber: string | null }[] = [];

    for (const operation of parsed.data.operations) {
      if (operationIds.has(operation.id)) {
        results.push({ operationId: operation.id, status: "FAILED", message: "Duplicate operation ID in batch" });
        continue;
      }
      operationIds.add(operation.id);

      if (operation.tenantId !== user.organizationId || operation.storeId !== storeId) {
        results.push({ operationId: operation.id, status: "FAILED", message: "Operation scope does not match the authenticated request" });
        continue;
      }

      if (operation.entityType === "INVENTORY") {
        try {
          const inventoryInput = adjustStockSchema.safeParse({
            ...(typeof operation.payload === "object" && operation.payload !== null ? operation.payload : {}),
            storeId,
            clientRef: operation.id,
          });
          if (!inventoryInput.success || inventoryInput.data.productId !== operation.entityId) {
            results.push({ operationId: operation.id, status: "FAILED", message: "Invalid inventory operation" });
            continue;
          }
          await requireStorePermission(storeId, "inventory:manage");
          await adjustStock(inventoryInput.data, user.organizationId, user.userId);
          results.push({ operationId: operation.id, status: "SYNCED" });
        } catch (error) {
          results.push({ operationId: operation.id, status: "FAILED", message: error instanceof Error ? error.message : "Inventory sync failed" });
        }
        continue;
      }

      if (operation.entityType === "PAYMENT") {
        try {
          const paymentInput = createPaymentSchema.safeParse({
            ...(typeof operation.payload === "object" && operation.payload !== null ? operation.payload : {}),
            clientId: operation.id,
            storeId,
          });
          if (!paymentInput.success) {
            results.push({ operationId: operation.id, status: "FAILED", message: "Invalid payment payload" });
            continue;
          }
          await createPayment(paymentInput.data, user.organizationId, storeId, user.userId);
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

      const saleInput = createSaleSchema.safeParse({
        ...(typeof operation.payload === "object" && operation.payload !== null ? operation.payload : {}),
        clientId: operation.id,
        storeId,
      });
      if (!saleInput.success) {
        results.push({ operationId: operation.id, status: "FAILED", message: "Invalid sale payload" });
        continue;
      }

      try {
        const sale = await createSale(saleInput.data, user.organizationId, user.userId);
        saleMappings.push({ operationId: operation.id, saleId: sale.id, invoiceNumber: sale.invoiceNumber ?? null });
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
    return NextResponse.json({ success: results.every((result) => result.status === "SYNCED"), data: { acknowledgedIds, results, saleMappings } });
  } catch (error) { return errorHandler(error); }
}
