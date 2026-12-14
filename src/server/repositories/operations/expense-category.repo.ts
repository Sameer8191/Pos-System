import "server-only";

import { db, type DbClient, type Tx } from "../../prisma/db";

type ExpenseCategoryClient = DbClient | Tx;

export type CreateExpenseCategoryData = {
  name: string;
  isActive?: boolean;
};

export type UpdateExpenseCategoryData = {
  name?: string;
  isActive?: boolean;
};

// Tenant-scoped reads. Soft-deleted categories stay out of normal results.
export const findExpenseCategoriesByTenantId = (
  tenantId: string,
  client: ExpenseCategoryClient = db,
) =>
  client.orm.public.ExpenseCategory
    .where({ tenantId, deletedAt: null })
    .all();

export const findExpenseCategoriesByIds = (
  ids: string[],
  tenantId: string,
  client: ExpenseCategoryClient = db,
) => {
  if (ids.length === 0) return Promise.resolve([]);

  return client.orm.public.ExpenseCategory
    .where({ tenantId, deletedAt: null })
    .where((category) => category.id.in(ids))
    .all();
};

export const findExpenseCategoryById = async (
  id: string,
  tenantId: string,
  client: ExpenseCategoryClient = db,
) => {
  const category = await client.orm.public.ExpenseCategory
    .whereUnique({ id, tenantId })
    .first();

  return !category || category.deletedAt !== null ? null : category;
};

export const findExpenseCategoryByName = async (
  name: string,
  tenantId: string,
  client: ExpenseCategoryClient = db,
) => {
  const category = await client.orm.public.ExpenseCategory
    .whereUnique({ tenantId, name })
    .first();

  return !category || category.deletedAt !== null ? null : category;
};

export const createExpenseCategory = (
  data: CreateExpenseCategoryData,
  tenantId: string,
  client: ExpenseCategoryClient = db,
) =>
  client.orm.public.ExpenseCategory.create({
    ...data,
    tenantId,
  });

export const updateExpenseCategory = async (
  id: string,
  tenantId: string,
  data: UpdateExpenseCategoryData,
  client: ExpenseCategoryClient = db,
) => {
  const category = await findExpenseCategoryById(id, tenantId, client);
  if (!category) return null;

  return client.orm.public.ExpenseCategory
    .whereUnique({ id, tenantId })
    .update(data);
};

export const deleteExpenseCategory = async (
  id: string,
  tenantId: string,
  client: ExpenseCategoryClient = db,
) => {
  const category = await findExpenseCategoryById(id, tenantId, client);
  if (!category) return null;

  return client.orm.public.ExpenseCategory
    .whereUnique({ id, tenantId })
    .update({
      // The unique key includes soft-deleted rows, so free the name for reuse.
      name: `${category.name}~del~${id.slice(-6)}`,
      deletedAt: new Date(),
      isActive: false,
    });
};
