import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { returnSaleItems } from "@/src/server/services/sales/sale-workflow.service";
import { db } from "@/src/server/prisma/db";
import { createReturnSchema } from "@/src/server/validators/sales/return.schema";
import { parseJsonBody } from "@/src/server/utils/request";

const bodySchema = createReturnSchema.extend({ storeId: z.cuid2() });

export const GET = async (request: NextRequest) => {
  try {
    const query = z.strictObject({ storeId: z.cuid2(), saleId: z.cuid2() }).safeParse({
      storeId: request.nextUrl.searchParams.get("storeId"),
      saleId: request.nextUrl.searchParams.get("saleId"),
    });
    if (!query.success) return NextResponse.json({ success: false, message: "Invalid sale ID or store ID" }, { status: 400 });
    const user = await requireStorePermission(query.data.storeId, "sales:read");
    const returns = await db.orm.public.AuditLog.where({ tenantId: user.organizationId, storeId: query.data.storeId, entityType: "SaleReturn", entityId: query.data.saleId }).orderBy((row) => row.createdAt.asc()).all();
    return NextResponse.json({ success: true, data: returns.map((row) => ({ id: row.id, createdAt: row.createdAt, ...(row.metadata && typeof row.metadata === "object" ? row.metadata : {}) })) }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, bodySchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:refund");
    const { storeId, ...data } = parsed.data;
    const result = await returnSaleItems(data, user.organizationId, storeId, user.userId);
    return NextResponse.json({ success: true, message: "Return recorded", data: result }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
