import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { createPayment, getPaymentsBySaleId } from "@/src/server/services/sales/payment.service";
import { createPaymentSchema } from "@/src/server/validators/sales/payment.schema";
import { parseJsonBody } from "@/src/server/utils/request";

const listQuerySchema = z.strictObject({
  storeId: z.cuid2(),
  saleId: z.cuid2(),
});

export const GET = async (request: NextRequest) => {
  try {
    const query = listQuerySchema.safeParse({
      storeId: request.nextUrl.searchParams.get("storeId"),
      saleId: request.nextUrl.searchParams.get("saleId"),
    });
    if (!query.success) {
      return NextResponse.json(
        { success: false, message: "Invalid query", errors: query.error.flatten() },
        { status: 400 },
      );
    }
    const user = await requireStorePermission(query.data.storeId, "sales:read");
    const payments = await getPaymentsBySaleId(
      query.data.saleId,
      user.organizationId,
      query.data.storeId,
    );
    return NextResponse.json({ success: true, data: payments }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, createPaymentSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    const payment = await createPayment(
      parsed.data,
      user.organizationId,
      parsed.data.storeId,
      user.userId,
    );
    return NextResponse.json(
      { success: true, message: "Payment recorded", data: payment },
      { status: 201 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
