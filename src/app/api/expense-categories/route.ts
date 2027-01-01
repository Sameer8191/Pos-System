import { NextRequest, NextResponse } from "next/server";
import { requireAnyStorePermission, requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createExpenseCategory, listExpenseCategories } from "@/src/server/services/operations/expense.service";
import { createExpenseCategorySchema } from "@/src/server/validators/operations/expense-category.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const GET = async () => {
  try {
    const user = await requireAnyStorePermission("sales:read");
    return NextResponse.json({ success: true, data: await listExpenseCategories(user.organizationId) });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const parsed = await parseJsonBody(request, createExpenseCategorySchema);
    if (!parsed.ok) return parsed.response;
    const category = await createExpenseCategory(parsed.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Expense category created", data: category }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
