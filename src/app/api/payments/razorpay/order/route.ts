import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { findSaleForPayment } from "@/src/server/repositories/sales/payment.repo";
import { createRazorpayOrder, getRazorpayKeyId } from "@/src/server/integrations/payments/razorpay.service";
import AppError from "@/src/server/utils/error";
import { parseJsonBody } from "@/src/server/utils/request";
import { getSaleOutstandingBalance } from "@/src/server/services/sales/payment.service";

const schema = z.strictObject({ storeId: z.cuid2(), saleId: z.cuid2() });

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, schema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    const sale = await findSaleForPayment(parsed.data.saleId, user.organizationId, parsed.data.storeId);
    if (!sale) throw new AppError("Sale not found", 404);
    if (String(sale.status) !== "COMPLETED") throw new AppError("Cannot take payment on this sale", 409);
    const amount = await getSaleOutstandingBalance(sale.id, user.organizationId, parsed.data.storeId);
    if (amount <= 0) throw new AppError("Sale is already fully paid", 409);
    const order = await createRazorpayOrder({
      amount,
      currency: "INR",
      receipt: sale.id,
      notes: { saleId: sale.id, tenantId: user.organizationId, storeId: parsed.data.storeId },
    });
    return NextResponse.json({ success: true, data: { ...order, keyId: getRazorpayKeyId() } }, { status: 201 });
  } catch (error) {
    return errorHandler(error);
  }
};
