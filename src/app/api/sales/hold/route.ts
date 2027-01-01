import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { createSale } from "@/src/server/services/sales/sale.service";
import { db } from "@/src/server/prisma/db";
import { createSaleSchema } from "@/src/server/validators/sales/sale.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const GET = async (request: NextRequest) => {
  try {
    const storeId = z.cuid2().safeParse(request.nextUrl.searchParams.get("storeId"));
    if (!storeId.success) return NextResponse.json({ success: false, message: "Invalid store ID" }, { status: 400 });
    const user = await requireStorePermission(storeId.data, "sales:read");
    const sales = await db.orm.public.Sale.where({ tenantId: user.organizationId, storeId: storeId.data, status: "HELD" }).orderBy((sale) => sale.createdAt.desc()).all();
    return NextResponse.json({ success: true, data: sales }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, createSaleSchema);
    if (!parsed.ok) return parsed.response;
    if (parsed.data.offlineSnapshot) return NextResponse.json({ success: false, message: "Offline sales must use sync" }, { status: 400 });
    if (parsed.data.amountPaid !== 0) return NextResponse.json({ success: false, message: "Held bills cannot have payments" }, { status: 400 });
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    if (parsed.data.discount > 0) await requireStorePermission(parsed.data.storeId, "sales:discount");
    const sale = await createSale(parsed.data, user.organizationId, user.userId, true);
    return NextResponse.json({ success: true, message: "Bill held", data: sale }, { status: 201 });
  } catch (error) {
    return errorHandler(error);
  }
};
