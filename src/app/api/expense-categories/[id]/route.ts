import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { updateExpenseCategory } from "@/src/server/services/operations/expense.service";
import { expenseCategoryIdSchema, updateExpenseCategorySchema } from "@/src/server/validators/operations/expense-category.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const PATCH = async (request: NextRequest, context: { params: Promise<{ id: string }> }) => {
  try {
    assertSafeOrigin(request);
    const { id } = await context.params;
    const parsedId = expenseCategoryIdSchema.safeParse({ categoryId: id });
    if (!parsedId.success) return NextResponse.json({ success: false, message: "Invalid expense category ID" }, { status: 400 });
    const user = await requirePermission("settings:manage");
    const parsed = await parseJsonBody(request, updateExpenseCategorySchema);
    if (!parsed.ok) return parsed.response;
    const category = await updateExpenseCategory(parsedId.data.categoryId, parsed.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Expense category updated", data: category });
  } catch (error) { return errorHandler(error); }
};
