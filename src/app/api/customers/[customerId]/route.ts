import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting } from "@/src/server/middleware/rate-limit";
import { updateCustomer } from "@/src/server/services/sales/customer.service";
import { updateCustomerSchema } from "@/src/server/validators/sales/customer.schema";
import { parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ customerId: string }> };
const requestSchema = z.strictObject({ storeId: z.cuid2(), customer: updateCustomerSchema });

export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    assertSafeOrigin(request);
    const limited = await routeRateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, requestSchema);
    if (!parsed.ok) return parsed.response;
    const customerId = z.cuid2().parse((await params).customerId);
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    if (parsed.data.customer.creditLimit !== undefined) {
      await requireStorePermission(parsed.data.storeId, "customers:credit-limit");
    }
    const customer = await updateCustomer(customerId, user.organizationId, parsed.data.customer);
    return NextResponse.json({ success: true, message: "Customer updated", data: customer });
  } catch (error) {
    return errorHandler(error);
  }
}
