import "server-only";
import { db, type DbClient, type Tx } from "../../prisma/db";
import { or } from "@prisma/orm-postgres/orm-client";
import type { Models } from "../../prisma/contract.d";

type Client = DbClient | Tx;
export type SupplierData = {
  tenantId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  notes?: string | null;
  isActive?: boolean;
};
export type SupplierFilters = {
  search?: string;
  isActive?: boolean;
  page?: number;
  limit?: number;
};
export const createSupplier = (data: SupplierData, client: Client = db) =>
  client.orm.public.Supplier.create({
    ...data,
    phone: data.phone ?? null,
    email: data.email ?? null,
    address: data.address ?? null,
    notes: data.notes ?? null,
    isActive: data.isActive ?? true,
  });
export const findSupplierById = (
  id: string,
  tenantId: string,
  client: Client = db,
) =>
  client.orm.public.Supplier.whereUnique({ id, tenantId })
    .where({ deletedAt: null })
    .first();
export const findSupplierByName = (
  name: string,
  tenantId: string,
  client: Client = db,
) =>
  client.orm.public.Supplier.where({ tenantId, name, deletedAt: null }).first();
export const findSuppliers = (
  tenantId: string,
  filters: SupplierFilters = {},
  client: Client = db,
) => {
  const page = Number.isFinite(filters.page)
    ? Math.max(1, Math.floor(filters.page!))
    : 1;
  const limit = Number.isFinite(filters.limit)
    ? Math.min(100, Math.max(1, Math.floor(filters.limit!)))
    : 20;
  let query = client.orm.public.Supplier.where({
    tenantId,
    deletedAt: null,
    ...(filters.isActive !== undefined && { isActive: filters.isActive }),
  });
  if (filters.search?.trim()) {
    const pattern = `%${filters.search.trim().replace(/[\\%_]/g, "\\$&")}%`;
    query = query.where((row) =>
      or(
        row.name.ilike(pattern),
        row.phone.ilike(pattern),
        row.email.ilike(pattern),
      ),
    );
  }
  return query
    .orderBy([(row) => row.name.asc(), (row) => row.id.asc()])
    .limit(limit)
    .offset((page - 1) * limit)
    .all();
};
export const updateSupplier = (
  id: string,
  tenantId: string,
  data: Partial<Omit<SupplierData, "tenantId">>,
  client: Client = db,
) =>
  client.orm.public.Supplier.whereUnique({ id, tenantId })
    .where({ deletedAt: null })
    .update(data);
export const deleteSupplier = (
  id: string,
  tenantId: string,
  client: Client = db,
) =>
  client.orm.public.Supplier.whereUnique({ id, tenantId })
    .where({ deletedAt: null })
    .update({ deletedAt: new Date() });
export type Supplier = Models.public_Supplier;
