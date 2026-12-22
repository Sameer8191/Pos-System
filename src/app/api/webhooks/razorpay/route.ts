import { NextRequest, NextResponse } from "next/server";
import { verifyAndParseRazorpayWebhook } from "@/src/server/integrations/payments/razorpay.webhook";
import { createPayment } from "@/src/server/services/sales/payment.service";
import { findSaleForPayment } from "@/src/server/repositories/sales/payment.repo";
import AppError from "@/src/server/utils/error";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createPaymentSchema } from "@/src/server/validators/sales/payment.schema";

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

export const POST = async (request: NextRequest) => {
  try {
    const rawBody = Buffer.from(await request.arrayBuffer());
    const verified = verifyAndParseRazorpayWebhook(
      rawBody,
      request.headers.get("x-razorpay-signature") ?? "",
      request.headers.get("x-razorpay-event-id"),
    );
    if (verified.event.event !== "payment.captured") {
      return NextResponse.json({ success: true, received: true });
    }

    const payment = record(verified.event.payload.payment);
    const entity = record(payment?.entity);
    const notes = record(entity?.notes);
    const saleId = notes?.saleId;
    const tenantId = notes?.tenantId;
    const storeId = notes?.storeId;
    const paymentId = entity?.id;
    const amount = entity?.amount;
    if (
      typeof saleId !== "string" || typeof tenantId !== "string" ||
      typeof storeId !== "string" || typeof paymentId !== "string" ||
      typeof amount !== "number" || !Number.isSafeInteger(amount)
    ) throw new AppError("Payment webhook is missing order details", 400);

    const sale = await findSaleForPayment(saleId, tenantId, storeId);
    if (!sale) throw new AppError("Payment sale was not found", 404);
    const input = createPaymentSchema.parse({
      clientId: `razorpay:${paymentId}`,
      saleId,
      storeId,
      method: "OTHER",
      amount,
      reference: paymentId,
    });
    await createPayment(input, tenantId, storeId, sale.cashierId);
    return NextResponse.json({ success: true, received: true });
  } catch (error) {
    return errorHandler(error);
  }
};
