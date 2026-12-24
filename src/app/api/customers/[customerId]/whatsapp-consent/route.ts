import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { db } from "@/src/server/prisma/db";
import { parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ customerId: string }> };
const schema = z.strictObject({ storeId: z.cuid2(), optedIn: z.boolean() });
export const PUT = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const parsed = await parseJsonBody(request, schema);
    if (!parsed.ok) return parsed.response;
    const customerId = z.cuid2().parse((await params).customerId);
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    const customer = await db.orm.public.Customer.where({ id: customerId, tenantId: user.organizationId }).first();
    if (!customer) return NextResponse.json({ success: false, message: "Customer not found" }, { status: 404 });
    if (parsed.data.optedIn && !customer.phone) return NextResponse.json({ success: false, message: "A customer mobile number is required" }, { status: 400 });
    const updated = await db.orm.public.Customer.whereUnique({ id: customerId, tenantId: user.organizationId }).update({ whatsappReceiptOptIn: parsed.data.optedIn, whatsappReceiptOptInAt: parsed.data.optedIn ? new Date() : null });
    return NextResponse.json({ success: true, data: { optedIn: updated?.whatsappReceiptOptIn, optedInAt: updated?.whatsappReceiptOptInAt } });
  } catch (error) { return errorHandler(error); }
};
