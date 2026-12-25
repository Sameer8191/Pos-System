import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { resumeSale } from "@/src/server/services/sales/sale-workflow.service";
import { parseJsonBody } from "@/src/server/utils/request";

const bodySchema = z.strictObject({ storeId: z.cuid2(), paymentMethod: z.enum(["CASH", "CARD", "UPI", "CREDIT", "WALLET", "OTHER"]), amountPaid: z.number().int().nonnegative(), tendered: z.number().int().nonnegative().optional() }).superRefine((data, ctx) => {
  if (data.paymentMethod === "CASH" && data.tendered !== undefined && data.tendered < data.amountPaid) ctx.addIssue({ code: "custom", path: ["tendered"], message: "Tendered amount cannot be less than amount paid" });
  if (data.paymentMethod !== "CASH" && data.tendered !== undefined) ctx.addIssue({ code: "custom", path: ["tendered"], message: "Tendered amount is only allowed for cash payments" });
});
const idSchema = z.cuid2();
type Context = { params: Promise<{ saleId: string }> };

export const POST = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const id = idSchema.safeParse((await params).saleId);
    if (!id.success) return NextResponse.json({ success: false, message: "Invalid sale ID" }, { status: 400 });
    const parsed = await parseJsonBody(request, bodySchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    const sale = await resumeSale(id.data, user.organizationId, parsed.data.storeId, user.userId, parsed.data.paymentMethod, parsed.data.amountPaid, parsed.data.tendered);
    return NextResponse.json({ success: true, message: "Held bill resumed", data: sale }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
