import "server-only";
import { db, type DbClient, type Tx } from "../../prisma/db";
import type { Models } from "../../prisma/contract.d";
type Client = DbClient | Tx;
export type CreatePurchaseData = {
  clientId?: string | null;
  requestHash?: string | null;
  tenantId: string;
  storeId: string;
  createdById: string;
  supplierId?: string | null;
  reference?: string | null;
  notes?: string | null;
  subtotal: number;
  taxTotal?: number;
  discount?: number;
  total: number;
  amountPaid?: number;
  status?: Models.public_Purchase["status"];
  receivedAt?: Date | null;
};
export type PurchaseFilters = {
  storeId?: string;
  supplierId?: string;
  status?: Models.public_Purchase["status"];
  from?: Date;
  to?: Date;
  page?: number;
  limit?: number;
};
export const createPurchase = (data: CreatePurchaseData, client: Client = db) =>
  client.orm.public.Purchase.create({
    ...data,
    supplierId: data.supplierId ?? null,
    reference: data.reference ?? null,
    notes: data.notes ?? null,
    taxTotal: data.taxTotal ?? 0,
    discount: data.discount ?? 0,
    amountPaid: data.amountPaid ?? 0,
    receivedAt: data.receivedAt ?? null,
  });
export const findPurchaseById = (
  id: string,
  tenantId: string,
  client: Client = db,
) => client.orm.public.Purchase.whereUnique({ id, tenantId }).first();
export const findPurchaseByStore = (
  id: string,
  tenantId: string,
  storeId: string,
  client: Client = db,
) =>
  client.orm.public.Purchase.whereUnique({ id, tenantId })
    .where({ storeId })
    .first();
export const findPurchases = (
  tenantId: string,
  filters: PurchaseFilters = {},
  client: Client = db,
) => {
  const page = Number.isFinite(filters.page)
    ? Math.max(1, Math.floor(filters.page!))
    : 1;
  const limit = Number.isFinite(filters.limit)
    ? Math.min(100, Math.max(1, Math.floor(filters.limit!)))
    : 20;
  let query = client.orm.public.Purchase.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
    ...(filters.supplierId && { supplierId: filters.supplierId }),
    ...(filters.status && { status: filters.status }),
  });
  if (filters.from)
    query = query.where((row) => row.createdAt.gte(filters.from!));
  if (filters.to) query = query.where((row) => row.createdAt.lte(filters.to!));
  return query
    .orderBy([(row) => row.createdAt.desc(), (row) => row.id.desc()])
    .limit(limit)
    .offset((page - 1) * limit)
    .all();
};
export const updatePurchase = (
  id: string,
  tenantId: string,
  data: Partial<
    Omit<CreatePurchaseData, "tenantId" | "storeId" | "createdById">
  >,
  client: Client = db,
) => client.orm.public.Purchase.whereUnique({ id, tenantId }).update(data);
export const updatePurchaseIfStatus = (
  id: string,
  tenantId: string,
  status: Models.public_Purchase["status"],
  data: Partial<
    Omit<CreatePurchaseData, "tenantId" | "storeId" | "createdById">
  >,
  client: Client = db,
) =>
  client.orm.public.Purchase.whereUnique({ id, tenantId })
    .where({ status })
    .update(data);
