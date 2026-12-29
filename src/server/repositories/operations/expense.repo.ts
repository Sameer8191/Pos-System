import "server-only";

import { or } from "@prisma/orm-postgres/orm-client";
import { db, type DbClient, type Tx } from "../../prisma/db";
import type { Models } from "../../prisma/contract.d";

export type PaymentMode = Models.public_Expense["method"];

type ExpenseClient = DbClient | Tx;

export type CreateExpenseData = {
  clientRef: string;
  tenantId: string;
  storeId: string;
  createdById: string;
  category: string;
  categoryId?: string | null;
  description: string;
  amount: number; // integer paise
  method?: PaymentMode;
  reference?: string | null;
  spentAt?: Date;
  notes?: string | null;
};

export type UpdateExpenseData = Partial<
  Omit<CreateExpenseData, "tenantId" | "storeId" | "createdById">
>;

export type ExpenseFilters = {
  category?: string;
  method?: PaymentMode;
  search?: string;
  startDate?: Date; // inclusive
  endBefore?: Date; // exclusive
  sortOrder?: "asc" | "desc";
};

export type ExpensePagination = {
  skip: number;
  take: number;
};

const MAX_PAGE_SIZE = 50;

// Ensure pagination is safe even when called outside validated routes.
const normalizePagination = ({ skip, take }: ExpensePagination) => ({
  skip: Number.isFinite(skip) ? Math.max(0, Math.floor(skip)) : 0,
  take: Number.isFinite(take)
    ? Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(take)))
    : MAX_PAGE_SIZE,
});

// Money is stored as positive integer paise.
const assertValidAmount = (amount: number) => {
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error("Expense amount must be a positive integer in paise");
  }
};

// Matches one live expense owned by this tenant and store.
const ownedExpense = (
  id: string,
  tenantId: string,
  storeId: string,
  client: ExpenseClient,
) =>
  client.orm.public.Expense
    .whereUnique({ id, tenantId })
    .where({ storeId, deletedAt: null });

// Tenant-scoped expense lookup.
export const findExpenseById = (
  id: string,
  tenantId: string,
  client: ExpenseClient = db,
) =>
  client.orm.public.Expense
    .whereUnique({ id, tenantId })
    .where({ deletedAt: null })
    .first();

// Tenant and store scoped expense lookup.
export const findExpenseByStoreId = (
  id: string,
  tenantId: string,
  storeId: string,
  client: ExpenseClient = db,
) => ownedExpense(id, tenantId, storeId, client).first();

// Tenant and store scoped expense listing.
export const findExpensesByStoreId = async (
  tenantId: string,
  storeId: string,
  filters: ExpenseFilters = {},
  pagination: ExpensePagination = { skip: 0, take: MAX_PAGE_SIZE },
  client: ExpenseClient = db,
) => {
  const { skip, take } = normalizePagination(pagination);
  const { category, method, search, startDate, endBefore, sortOrder } = filters;

  let query = client.orm.public.Expense.where({
    tenantId,
    storeId,
    deletedAt: null,
    ...(category && { category }),
    ...(method && { method }),
  });

  if (startDate) {
    query = query.where((expense) => expense.spentAt.gte(startDate));
  }

  if (endBefore) {
    query = query.where((expense) => expense.spentAt.lt(endBefore));
  }

  if (search?.trim()) {
    const pattern = `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`;

    query = query.where((expense) =>
      or(
        expense.category.ilike(pattern),
        expense.description.ilike(pattern),
        expense.reference.ilike(pattern),
        expense.notes.ilike(pattern),
      ),
    );
  }

  const pageQuery = query.orderBy([
    (expense) =>
      sortOrder === "asc" ? expense.spentAt.asc() : expense.spentAt.desc(),
    (expense) => expense.id.asc(),
  ]);

  const [items, count] = await Promise.all([
    pageQuery.limit(take).offset(skip).all(),
    query.aggregate((aggregate) => ({
      total: aggregate.count(),
    })),
  ]);

  return { items, total: count.total, skip, take };
};

export const findExpenseByClientRef = (
  tenantId: string,
  clientRef: string,
  client: ExpenseClient = db,
) => client.orm.public.Expense.whereUnique({ tenantId, clientRef }).first();

// Create expense. The service must verify that categoryId belongs to the tenant.
export const createExpense = async (
  data: CreateExpenseData,
  client: ExpenseClient = db,
) => {
  assertValidAmount(data.amount);

  return client.orm.public.Expense.create({
    ...data,
    categoryId: data.categoryId ?? null,
    reference: data.reference ?? null,
    notes: data.notes ?? null,
  });
};

// Atomic update: ownership and soft-delete checks are part of the write.
// Returns null if no expense matches.
export const updateExpense = async (
  id: string,
  tenantId: string,
  storeId: string,
  data: UpdateExpenseData,
  client: ExpenseClient = db,
) => {
  if (Object.values(data).every((value) => value === undefined)) {
    throw new Error("At least one expense field must be provided");
  }

  if (data.amount !== undefined) assertValidAmount(data.amount);

  return ownedExpense(id, tenantId, storeId, client).update(data);
};

// Soft-delete to preserve accounting records. Returns null if no expense matches.
export const deleteExpense = (
  id: string,
  tenantId: string,
  storeId: string,
  client: ExpenseClient = db,
) =>
  ownedExpense(id, tenantId, storeId, client).update({
    deletedAt: new Date(),
  });
