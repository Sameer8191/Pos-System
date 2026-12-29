import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { db } from "@/src/server/prisma/db";
import { createAuditLog } from "@/src/server/repositories/core/audit-log.repo";
import { parseJsonBody } from "@/src/server/utils/request";
import AppError from "@/src/server/utils/error";

const bodySchema = z.strictObject({
  storeId: z.cuid2(),
  confirmationReference: z.string().trim().min(1).max(100),
});
type Context = { params: Promise<{ refundId: string }> };

export const POST = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const refundId = z.cuid2().safeParse((await params).refundId);
    if (!refundId.success) {
      return NextResponse.json({ success: false, message: "Invalid refund ID" }, { status: 400 });
    }
    const parsed = await parseJsonBody(request, bodySchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:refund");
    const result = await db.transaction(async (tx) => {
      const refund = await tx.orm.public.PaymentRefund.where({
        id: refundId.data,
        tenantId: user.organizationId,
        storeId: parsed.data.storeId,
      }).forUpdate().first();
      if (!refund) throw new AppError("Refund not found", 404);
      if (refund.status === "COMPLETED") return refund;
      if (refund.method === "CASH") throw new AppError("Cash refunds are recorded with the cash drawer", 409);
      const updated = await tx.orm.public.PaymentRefund.where({
        id: refund.id,
        tenantId: user.organizationId,
        storeId: parsed.data.storeId,
        status: "PENDING",
      }).update({
        status: "COMPLETED",
        confirmedAt: new Date(),
        confirmedById: user.userId,
        confirmationReference: parsed.data.confirmationReference,
      });
      if (!updated) throw new AppError("Refund changed concurrently", 409);
      await createAuditLog({
        tenantId: user.organizationId,
        storeId: parsed.data.storeId,
        userId: user.userId,
        deviceId: null,
        action: "payment_refund.confirmed",
        entityType: "PaymentRefund",
        entityId: refund.id,
        metadata: { amount: refund.amount, method: refund.method, saleId: refund.saleId, confirmationReference: parsed.data.confirmationReference },
        ipAddress: null,
      }, tx);
      return { ...refund, status: "COMPLETED" as const, confirmedAt: new Date(), confirmedById: user.userId, confirmationReference: parsed.data.confirmationReference };
    });
    return NextResponse.json({ success: true, message: "Refund confirmed", data: result }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};
