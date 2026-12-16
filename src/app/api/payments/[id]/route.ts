import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { getPayment } from "@/src/server/services/sales/payment.service";
import { paymentIdSchema } from "@/src/server/validators/sales/payment.schema";

type Context = { params: Promise<{ id: string }> };
const storeQuerySchema = z.strictObject({ storeId: z.cuid2() });

export const GET = async (request: NextRequest, { params }: Context) => {
  try {
    const { id } = await params;
    const parsedId = paymentIdSchema.safeParse({ id });
    const parsedQuery = storeQuerySchema.safeParse({
      storeId: request.nextUrl.searchParams.get("storeId"),
    });
    if (!parsedId.success || !parsedQuery.success) {
      return NextResponse.json({ success: false, message: "Invalid payment ID or store ID" }, { status: 400 });
    }
    const user = await requireStorePermission(parsedQuery.data.storeId, "sales:read");
    const payment = await getPayment(parsedId.data.id, user.organizationId, parsedQuery.data.storeId);
    return NextResponse.json({ success: true, data: payment }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};
