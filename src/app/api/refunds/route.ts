import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { db } from "@/src/server/prisma/db";

export const GET = async (request: NextRequest) => {
  try {
    const query = z.strictObject({ storeId: z.cuid2() }).safeParse({
      storeId: request.nextUrl.searchParams.get("storeId"),
    });
    if (!query.success) {
      return NextResponse.json({ success: false, message: "Invalid store ID" }, { status: 400 });
    }
    const user = await requireStorePermission(query.data.storeId, "sales:refund");
    const refunds = await db.orm.public.PaymentRefund.where({
      tenantId: user.organizationId,
      storeId: query.data.storeId,
      status: "PENDING",
    }).orderBy((refund) => refund.createdAt.asc()).all();
    return NextResponse.json({ success: true, data: refunds }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};
