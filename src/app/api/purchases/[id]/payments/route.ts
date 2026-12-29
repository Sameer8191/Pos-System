import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { recordSupplierPayment } from "@/src/server/services/inventory/purchase.service";
import { supplierPaymentSchema, purchaseIdSchema } from "@/src/server/validators/inventory/purchase.schema";
import { parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ id: string }> };

export const POST = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const id = purchaseIdSchema.safeParse(await params);
    if (!id.success) return NextResponse.json({ success: false, message: "Invalid purchase ID" }, { status: 400 });
    const parsed = await parseJsonBody(request, supplierPaymentSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "inventory:manage");
    const data = await recordSupplierPayment(id.data.id, parsed.data, user.organizationId, user.userId);
    return NextResponse.json({ success: true, message: data.duplicate ? "Supplier payment already recorded" : "Supplier payment recorded", data }, { status: data.duplicate ? 200 : 201 });
  } catch (error) {
    return errorHandler(error);
  }
};
