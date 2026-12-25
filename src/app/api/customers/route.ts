import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { createCustomer, listCustomers } from "@/src/server/services/sales/customer.service";
import { createCustomerSchema } from "@/src/server/validators/sales/customer.schema";
import { parseJsonBody } from "@/src/server/utils/request";

const querySchema = z.strictObject({
  storeId: z.cuid2(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
const createSchema = z.strictObject({
  storeId: z.cuid2(),
  customer: createCustomerSchema,
});

export const GET = async (request: NextRequest) => {
  try {
    const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ success: false, message: "Invalid query", errors: query.error.flatten() }, { status: 400 });
    const user = await requireStorePermission(query.data.storeId, "sales:read");
    const result = await listCustomers(user.organizationId, query.data.search, query.data.page, query.data.limit);
    return NextResponse.json({ success: true, data: result.items, pagination: { total: result.total, page: query.data.page, limit: query.data.limit, totalPages: Math.ceil(result.total / query.data.limit) } }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const rateLimitResponse = await rateLimiting(request);
    if (rateLimitResponse) return rateLimitResponse;
    const parsed = await parseJsonBody(request, createSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    if ((parsed.data.customer.creditLimit ?? 0) > 0) {
      await requireStorePermission(parsed.data.storeId, "customers:credit-limit");
    }
    const customer = await createCustomer(parsed.data.customer, user.organizationId);
    return NextResponse.json({ success: true, message: "Customer created", data: customer }, { status: 201 });
  } catch (error) {
    return errorHandler(error);
  }
};
