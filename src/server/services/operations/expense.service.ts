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
import { db } from "../../prisma/db";
import { createCashTransaction } from "../../repositories/operations/cash-transaction.repo";
import { withDbRetry } from "../../utils/db-retry";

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

  return withDbRetry(() => db.transaction(async (tx) => {
    const expense = await createExpenseRecord({
      tenantId,
      storeId,
      createdById: actorId,
      ...data,
      categoryId,
      spentAt: data.spentAt ? new Date(data.spentAt) : undefined,
    }, tx);
    if ((data.method ?? "CASH") === "CASH") {
      await createCashTransaction({
        tenantId, storeId, actorId, amount: -data.amount, method: "CASH",
        sourceType: "EXPENSE", sourceId: expense.id,
        idempotencyKey: `expense:${expense.id}:cash`, note: data.description,
      }, tx);
    }
    return expense;
  }));
};

export const updateExpense = async (
  id: string,
  tenantId: string,
  storeId: string,
  data: UpdateExpenseInput,
  actorId: string,
) => {
  await assertStore(storeId, tenantId);

  const { spentAt, ...fields } = data;
  const updateData = {
    ...fields,
    ...(fields.category !== undefined && {
      categoryId: await resolveCategory(fields.category, tenantId),
    }),
    ...(spentAt !== undefined && { spentAt: new Date(spentAt) }),
  };
  return withDbRetry(() => db.transaction(async (tx) => {
    const existing = await findExpenseByStoreId(id, tenantId, storeId, tx);
    if (!existing) throw new AppError("Expense not found", 404);
    const updated = await updateExpenseRecord(id, tenantId, storeId, updateData, tx);
    if (!updated) throw new AppError("Expense not found", 404);
    const oldCash = existing.method === "CASH" ? existing.amount : 0;
    const newCash = updated.method === "CASH" ? updated.amount : 0;
    const delta = oldCash - newCash;
    if (delta !== 0) {
      await createCashTransaction({
        tenantId, storeId, actorId, amount: delta,
        method: "CASH", sourceType: "EXPENSE", sourceId: id,
        idempotencyKey: `expense:${id}:edit:${crypto.randomUUID()}`,
        note: "Expense cash reconciliation",
      }, tx);
    }
    return updated;
  }));
};

export const deleteExpense = async (
  id: string,
  tenantId: string,
  storeId: string,
  actorId: string,
) => {
  await assertStore(storeId, tenantId);
  return withDbRetry(() => db.transaction(async (tx) => {
    const existing = await findExpenseByStoreId(id, tenantId, storeId, tx);
    if (!existing) throw new AppError("Expense not found", 404);
    const deleted = await deleteExpenseRecord(id, tenantId, storeId, tx);
    if (!deleted) throw new AppError("Expense not found", 404);
    if (existing.method === "CASH") {
      await createCashTransaction({
        tenantId, storeId, actorId,
        amount: existing.amount, method: "CASH", sourceType: "EXPENSE",
        sourceId: id, idempotencyKey: `expense:${id}:delete:${crypto.randomUUID()}`,
        note: "Reverse deleted cash expense",
      }, tx);
    }
    return deleted;
  }));
};
