import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { voidSale } from "@/src/server/services/sales/sale-workflow.service";
import { parseJsonBody } from "@/src/server/utils/request";

const bodySchema = z.strictObject({ storeId: z.cuid2(), reason: z.string().trim().min(1).max(500) });
type Context = { params: Promise<{ saleId: string }> };

export const POST = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const id = z.cuid2().safeParse((await params).saleId);
    if (!id.success) return NextResponse.json({ success: false, message: "Invalid sale ID" }, { status: 400 });
    const parsed = await parseJsonBody(request, bodySchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:void");
    const sale = await voidSale(id.data, user.organizationId, parsed.data.storeId, user.userId, parsed.data.reason);
    return NextResponse.json({ success: true, message: "Sale voided", data: sale }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
