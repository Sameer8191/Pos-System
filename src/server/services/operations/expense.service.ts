import "server-only";

import {
  createExpense as createExpenseRecord,
  deleteExpense as deleteExpenseRecord,
  findExpenseByStoreId,
  findExpensesByStoreId,
  updateExpense as updateExpenseRecord,
} from "../../repositories/operations/expense.repo";
import { findExpenseCategoryByName } from "../../repositories/operations/expense-category.repo";
import { findActiveStoreByIdForTenant } from "../../repositories/core/store.repo";
import type {
  CreateExpenseInput,
  ExpenseQueryInput,
  UpdateExpenseInput,
} from "../../validators/operations/expense.schema";
import AppError from "../../utils/error";

const assertStore = async (storeId: string, tenantId: string) => {
  const store = await findActiveStoreByIdForTenant(storeId, tenantId);
  if (!store) throw new AppError("Store not found", 404);
};

// Attach a managed category when the entered label matches one in this tenant.
const resolveCategory = async (category: string, tenantId: string) => {
  const managedCategory = await findExpenseCategoryByName(category, tenantId);
  if (managedCategory && !managedCategory.isActive) {
    throw new AppError("Expense category is inactive", 400);
  }

  return managedCategory?.id ?? null;
};

export const getExpense = async (
  id: string,
  tenantId: string,
  storeId: string,
) => {
  const expense = await findExpenseByStoreId(id, tenantId, storeId);
  if (!expense) throw new AppError("Expense not found", 404);
  return expense;
};

export const getExpenses = async (
  storeId: string,
  tenantId: string,
  query: Partial<ExpenseQueryInput> = {},
) => {
  await assertStore(storeId, tenantId);

  const page = query.page ?? 1;
  const take = query.limit ?? 10;
  const endBefore = query.endDate
    ? new Date(new Date(query.endDate).getTime() + 1)
    : undefined;

  const result = await findExpensesByStoreId(
    tenantId,
    storeId,
    {
      category: query.category,
      method: query.method,
      search: query.search,
      startDate: query.startDate ? new Date(query.startDate) : undefined,
      endBefore,
      sortOrder: query.sortOrder,
    },
    { skip: (page - 1) * take, take },
  );

  return { ...result, page, limit: take };
};

export const createExpense = async (
  data: CreateExpenseInput,
  tenantId: string,
  storeId: string,
  actorId: string,
) => {
  await assertStore(storeId, tenantId);
  const categoryId = await resolveCategory(data.category, tenantId);

  return createExpenseRecord({
    tenantId,
    storeId,
    createdById: actorId,
    ...data,
    categoryId,
    spentAt: data.spentAt ? new Date(data.spentAt) : undefined,
  });
};

export const updateExpense = async (
  id: string,
  tenantId: string,
  storeId: string,
  data: UpdateExpenseInput,
) => {
  await assertStore(storeId, tenantId);
  await getExpense(id, tenantId, storeId);

  const { spentAt, ...fields } = data;
  const updateData = {
    ...fields,
    ...(fields.category !== undefined && {
      categoryId: await resolveCategory(fields.category, tenantId),
    }),
    ...(spentAt !== undefined && { spentAt: new Date(spentAt) }),
  };
  const updated = await updateExpenseRecord(id, tenantId, storeId, updateData);
  if (!updated) throw new AppError("Expense not found", 404);
  return updated;
};

export const deleteExpense = async (
  id: string,
  tenantId: string,
  storeId: string,
) => {
  await assertStore(storeId, tenantId);
  const deleted = await deleteExpenseRecord(id, tenantId, storeId);
  if (!deleted) throw new AppError("Expense not found", 404);
  return deleted;
};
