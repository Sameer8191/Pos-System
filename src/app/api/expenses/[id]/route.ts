import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { deleteExpense, getExpense, updateExpense } from "@/src/server/services/operations/expense.service";
import { expenseIdSchema, updateExpenseSchema } from "@/src/server/validators/operations/expense.schema";
import { parseJsonBody } from "@/src/server/utils/request";
import { z } from "zod";

type Context = { params: Promise<{ id: string }> };
const storeIdFrom = (request: NextRequest) => z.cuid2().safeParse(request.nextUrl.searchParams.get("storeId"));

export const GET = async (request: NextRequest, { params }: Context) => {
  try {
    const { id } = await params;
    const parsedId = expenseIdSchema.safeParse({ id });
    const storeId = storeIdFrom(request);
    if (!parsedId.success || !storeId.success) return NextResponse.json({ success: false, message: "Invalid expense or store ID" }, { status: 400 });
    const user = await requireStorePermission(storeId.data, "sales:read");
    const data = await getExpense(id, user.organizationId, storeId.data);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const PATCH = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const { id } = await params;
    const parsedId = expenseIdSchema.safeParse({ id });
    const storeId = storeIdFrom(request);
    if (!parsedId.success || !storeId.success) return NextResponse.json({ success: false, message: "Invalid expense or store ID" }, { status: 400 });
    const body = await parseJsonBody(request, updateExpenseSchema);
    if (!body.ok) return body.response;
    const user = await requireStorePermission(storeId.data, "sales:create");
    const data = await updateExpense(id, user.organizationId, storeId.data, body.data, user.userId);
    return NextResponse.json({ success: true, message: "Expense updated", data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const DELETE = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const { id } = await params;
    const parsedId = expenseIdSchema.safeParse({ id });
    const storeId = storeIdFrom(request);
    if (!parsedId.success || !storeId.success) return NextResponse.json({ success: false, message: "Invalid expense or store ID" }, { status: 400 });
    const user = await requireStorePermission(storeId.data, "sales:create");
    const data = await deleteExpense(id, user.organizationId, storeId.data, user.userId);
    return NextResponse.json({ success: true, message: "Expense deleted", data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
