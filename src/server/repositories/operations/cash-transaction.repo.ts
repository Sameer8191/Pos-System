import "server-only";

import { db, type DbClient, type Tx } from "../../prisma/db";
import type { Models } from "../../prisma/contract.d";

type CashTransactionClient = DbClient | Tx;

export type CreateCashTransactionData = {
  tenantId: string;
  storeId: string;
  actorId: string;
  shiftId?: string | null;
  amount: number;
  method: Models.public_CashTransaction["method"];
  sourceType: string;
  sourceId: string;
  idempotencyKey: string;
  note?: string | null;
};

export type CashTransactionQuery = {
  storeId?: string;
  shiftId?: string;
  method?: Models.public_CashTransaction["method"];
  from?: Date;
  to?: Date;
  page?: number;
  limit?: number;
};

export const createCashTransaction = (
  data: CreateCashTransactionData,
  client: CashTransactionClient = db,
) => {
  if (!Number.isSafeInteger(data.amount) || data.amount === 0) {
    throw new Error(
      "Cash transaction amount must be a non-zero integer in paise",
    );
  }
  return client.orm.public.CashTransaction.create({
    ...data,
    note: data.note ?? null,
  });
};

export const findCashTransactionById = (
  tenantId: string,
  id: string,
  client: CashTransactionClient = db,
) => client.orm.public.CashTransaction.whereUnique({ id, tenantId }).first();

export const findCashTransactionByIdempotencyKey = (
  tenantId: string,
  idempotencyKey: string,
  client: CashTransactionClient = db,
) =>
  client.orm.public.CashTransaction.whereUnique({
    tenantId,
    idempotencyKey,
  }).first();

export const findCashTransactions = (
  tenantId: string,
  filters: CashTransactionQuery = {},
  client: CashTransactionClient = db,
) => {
  const page = Number.isFinite(filters.page)
    ? Math.max(1, Math.floor(filters.page!))
    : 1;
  const limit = Number.isFinite(filters.limit)
    ? Math.min(100, Math.max(1, Math.floor(filters.limit!)))
    : 20;
  const skip = (page - 1) * limit;
  let query = client.orm.public.CashTransaction.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
    ...(filters.method && { method: filters.method }),
    ...(filters.shiftId && { shiftId: filters.shiftId }),
  });
  if (filters.from)
    query = query.where((row) => row.createdAt.gte(filters.from!));
  if (filters.to) query = query.where((row) => row.createdAt.lte(filters.to!));
  return query
    .orderBy([(row) => row.createdAt.desc(), (row) => row.id.desc()])
    .limit(limit)
    .offset(skip)
    .all();
};
