import "server-only";
import { db, type DbClient, type Tx } from "../../prisma/db";
import type { Models } from "../../prisma/contract.d";

type Client = DbClient | Tx;
export type CreateCustomerLedgerEntryData = {
  tenantId: string;
  storeId: string;
  customerId: string;
  actorId: string;
  amount: number;
  sourceType: string;
  sourceId: string;
  clientRef: string;
  note?: string | null;
};
export type CustomerLedgerFilters = {
  storeId?: string;
  customerId?: string;
  from?: Date;
  to?: Date;
  page?: number;
  limit?: number;
};

export const createCustomerLedgerEntry = (
  data: CreateCustomerLedgerEntryData,
  client: Client = db,
) =>
  client.orm.public.CustomerLedgerEntry.create({
    ...data,
    note: data.note ?? null,
  });

export const findCustomerLedgerEntryByClientRef = (
  tenantId: string,
  clientRef: string,
  client: Client = db,
) =>
  client.orm.public.CustomerLedgerEntry.whereUnique({
    tenantId,
    clientRef,
  }).first();

export const findCustomerLedgerEntryById = (
  tenantId: string,
  id: string,
  client: Client = db,
) =>
  client.orm.public.CustomerLedgerEntry.whereUnique({ id, tenantId }).first();

export const findCustomerLedgerEntries = (
  tenantId: string,
  filters: CustomerLedgerFilters = {},
  client: Client = db,
) => {
  const page = Number.isFinite(filters.page)
    ? Math.max(1, Math.floor(filters.page!))
    : 1;
  const limit = Number.isFinite(filters.limit)
    ? Math.min(100, Math.max(1, Math.floor(filters.limit!)))
    : 20;
  let query = client.orm.public.CustomerLedgerEntry.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
    ...(filters.customerId && { customerId: filters.customerId }),
  });
  if (filters.from)
    query = query.where((entry) => entry.createdAt.gte(filters.from!));
  if (filters.to)
    query = query.where((entry) => entry.createdAt.lte(filters.to!));
  return query
    .orderBy([(entry) => entry.createdAt.desc(), (entry) => entry.id.desc()])
    .limit(limit)
    .offset((page - 1) * limit)
    .all();
};

export type CustomerLedgerEntry = Models.public_CustomerLedgerEntry;
