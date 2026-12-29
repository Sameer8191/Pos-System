import "server-only";

import {
  createExpense as createExpenseRecord,
  deleteExpense as deleteExpenseRecord,
  findExpenseByClientRef,
  findExpenseByStoreId,
  findExpensesByStoreId,
  updateExpense as updateExpenseRecord,
} from "../../repositories/operations/expense.repo";
import { createExpenseCategory as createExpenseCategoryRecord, findExpenseCategoriesByTenantId, findExpenseCategoryById, findExpenseCategoryByName, updateExpenseCategory as updateExpenseCategoryRecord } from "../../repositories/operations/expense-category.repo";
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
import { lockOpenShiftByStore } from "../../repositories/operations/shift.repo";
import type { CreateExpenseCategoryInput, UpdateExpenseCategoryInput } from "../../validators/operations/expense-category.schema";

const assertStore = async (storeId: string, tenantId: string) => {
  const store = await findActiveStoreByIdForTenant(storeId, tenantId);
  if (!store) throw new AppError("Store not found", 404);
};

const expenseAuditSnapshot = (expense: {
  id: string; category: string; categoryId: string | null; description: string;
  amount: number; method: string; reference: string | null; spentAt: Date;
  notes: string | null; deletedAt: Date | null;
}) => ({
  id: expense.id,
  category: expense.category,
  categoryId: expense.categoryId,
  description: expense.description,
  amount: expense.amount,
  method: expense.method,
  reference: expense.reference,
  spentAt: expense.spentAt.toISOString(),
  notes: expense.notes,
  deletedAt: expense.deletedAt?.toISOString() ?? null,
});

// Attach a managed category when the entered label matches one in this tenant.
const resolveCategory = async (category: string, tenantId: string) => {
  const managedCategory = await findExpenseCategoryByName(category, tenantId);
  if (managedCategory && !managedCategory.isActive) {
    throw new AppError("Expense category is inactive", 400);
  }

  return managedCategory?.id ?? null;
};

export const listExpenseCategories = async (tenantId: string) =>
  (await findExpenseCategoriesByTenantId(tenantId))
    .sort((a, b) => a.name.localeCompare(b.name));

export const createExpenseCategory = async (data: CreateExpenseCategoryInput, tenantId: string) => {
  if (await findExpenseCategoryByName(data.name, tenantId)) {
    throw new AppError("Expense category already exists", 409);
  }
  return createExpenseCategoryRecord(data, tenantId);
};

export const updateExpenseCategory = async (id: string, data: UpdateExpenseCategoryInput, tenantId: string) => {
  const category = await findExpenseCategoryById(id, tenantId);
  if (!category) throw new AppError("Expense category not found", 404);
  if (data.name && data.name !== category.name && await findExpenseCategoryByName(data.name, tenantId)) {
    throw new AppError("Expense category already exists", 409);
  }
  return updateExpenseCategoryRecord(id, tenantId, data);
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

  return withDbRetry(() => db.transaction(async (tx) => {
    // Serialize retries per store before checking the tenant-wide idempotency key.
    const store = await tx.orm.public.Store.where({ id: storeId, tenantId, isActive: true, deletedAt: null }).forNoKeyUpdate().first();
    if (!store) throw new AppError("Store not found", 404);
    const saved = await findExpenseByClientRef(tenantId, data.clientRef, tx);
    if (saved) {
      if (saved.storeId !== storeId) throw new AppError("Client reference was already used", 409);
      return saved;
    }
    const categoryId = await resolveCategory(data.category, tenantId);
    const shift = (data.method ?? "CASH") === "CASH"
      ? await lockOpenShiftByStore(tenantId, storeId, tx)
      : null;
    if ((data.method ?? "CASH") === "CASH" && !shift) {
      throw new AppError("An open shift is required for cash expenses", 409);
    }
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
        tenantId, storeId, actorId, shiftId: shift!.id, amount: -data.amount, method: "CASH",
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

  const { spentAt, cashCorrection = "RECONCILE", ...fields } = data;
  const updateData = {
    ...fields,
    ...(fields.category !== undefined && {
      categoryId: await resolveCategory(fields.category, tenantId),
    }),
    ...(spentAt !== undefined && { spentAt: new Date(spentAt) }),
  };
  return withDbRetry(() => db.transaction(async (tx) => {
    const shift = cashCorrection === "RECONCILE"
      ? await lockOpenShiftByStore(tenantId, storeId, tx)
      : null;
    const existing = await findExpenseByStoreId(id, tenantId, storeId, tx);
    if (!existing) throw new AppError("Expense not found", 404);
    const oldCash = existing.method === "CASH" ? existing.amount : 0;
    const nextMethod = fields.method ?? existing.method;
    const nextAmount = fields.amount ?? existing.amount;
    const newCash = nextMethod === "CASH" ? nextAmount : 0;
    const needsCashReconciliation = oldCash !== newCash;
    if (cashCorrection === "RECONCILE" && needsCashReconciliation && !shift) {
      throw new AppError("An open shift is required to reconcile cash expenses", 409);
    }
    const updated = await updateExpenseRecord(id, tenantId, storeId, updateData, tx);
    if (!updated) throw new AppError("Expense not found", 404);
    const updatedCash = updated.method === "CASH" ? updated.amount : 0;
    const delta = cashCorrection === "RECONCILE" ? oldCash - updatedCash : 0;
    if (delta !== 0) {
      await createCashTransaction({
        tenantId, storeId, actorId, shiftId: shift!.id, amount: delta,
        method: "CASH", sourceType: "EXPENSE", sourceId: id,
        idempotencyKey: `expense:${id}:edit:${crypto.randomUUID()}`,
        note: "Expense cash reconciliation",
      }, tx);
    }
    await tx.orm.public.AuditLog.create({
      tenantId, storeId, userId: actorId, deviceId: null,
      action: "expense.updated", entityType: "Expense", entityId: id,
      metadata: { before: expenseAuditSnapshot(existing), after: expenseAuditSnapshot(updated), cashCorrection },
      ipAddress: null,
    });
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
    const shift = existing.method === "CASH"
      ? await lockOpenShiftByStore(tenantId, storeId, tx)
      : null;
    if (existing.method === "CASH" && !shift) {
      throw new AppError("An open shift is required to reconcile cash expenses", 409);
    }
    const deleted = await deleteExpenseRecord(id, tenantId, storeId, tx);
    if (!deleted) throw new AppError("Expense not found", 404);
    if (existing.method === "CASH") {
      await createCashTransaction({
        tenantId, storeId, actorId,
        shiftId: shift!.id,
        amount: existing.amount, method: "CASH", sourceType: "EXPENSE",
        sourceId: id, idempotencyKey: `expense:${id}:delete:${crypto.randomUUID()}`,
        note: "Reverse deleted cash expense",
      }, tx);
    }
    await tx.orm.public.AuditLog.create({
      tenantId, storeId, userId: actorId, deviceId: null,
      action: "expense.deleted", entityType: "Expense", entityId: id,
      metadata: { before: expenseAuditSnapshot(existing), after: null },
      ipAddress: null,
    });
    return deleted;
  }));
};
