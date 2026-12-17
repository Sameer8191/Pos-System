import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createExpense, getExpenses } from "@/src/server/services/operations/expense.service";
import { createExpenseSchema, expenseQuerySchema } from "@/src/server/validators/operations/expense.schema";
import { parseJsonBody } from "@/src/server/utils/request";
import { z } from "zod";

export const GET = async (request: NextRequest) => {
  try {
    const storeId = z.cuid2().safeParse(request.nextUrl.searchParams.get("storeId"));
    const query = expenseQuerySchema.safeParse(Object.fromEntries([...request.nextUrl.searchParams].filter(([key]) => key !== "storeId")));
    if (!storeId.success || !query.success) return NextResponse.json({ success: false, message: "Invalid query", errors: query.success ? undefined : query.error.flatten() }, { status: 400 });
    const user = await requireStorePermission(storeId.data, "sales:read");
    const data = await getExpenses(storeId.data, user.organizationId, query.data);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const storeId = z.cuid2().safeParse(new URL(request.url).searchParams.get("storeId"));
    if (!storeId.success) return NextResponse.json({ success: false, message: "Invalid store ID" }, { status: 400 });
    const parsed = await parseJsonBody(request, createExpenseSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(storeId.data, "sales:create");
    const data = await createExpense(parsed.data, user.organizationId, storeId.data, user.userId);
    return NextResponse.json({ success: true, message: "Expense created", data }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
