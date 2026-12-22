import "server-only";
import { db, type DbClient, type Tx } from "../../prisma/db";
import type { Models } from "../../prisma/contract.d";
type Client = DbClient | Tx;
export type OpenShiftData = {
  tenantId: string;
  storeId: string;
  openedById: string;
  openingCash: number;
  notes?: string | null;
};
export type ShiftFilters = {
  storeId?: string;
  status?: Models.public_Shift["status"];
  from?: Date;
  to?: Date;
  page?: number;
  limit?: number;
};
export const createShift = (data: OpenShiftData, client: Client = db) =>
  client.orm.public.Shift.create({ ...data, notes: data.notes ?? null });
export const findShiftById = (
  id: string,
  tenantId: string,
  client: Client = db,
) => client.orm.public.Shift.whereUnique({ id, tenantId }).first();
export const findOpenShiftByStore = (
  tenantId: string,
  storeId: string,
  client: Client = db,
) =>
  client.orm.public.Shift.where({ tenantId, storeId, status: "OPEN" }).first();
export const lockOpenShiftByStore = (
  tenantId: string,
  storeId: string,
  client: Tx,
) => client.orm.public.Shift.where({ tenantId, storeId, status: "OPEN" }).forNoKeyUpdate().first();
export const findShifts = (
  tenantId: string,
  filters: ShiftFilters = {},
  client: Client = db,
) => {
  const page = Number.isFinite(filters.page)
    ? Math.max(1, Math.floor(filters.page!))
    : 1;
  const limit = Number.isFinite(filters.limit)
    ? Math.min(100, Math.max(1, Math.floor(filters.limit!)))
    : 20;
  let query = client.orm.public.Shift.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
    ...(filters.status && { status: filters.status }),
  });
  if (filters.from)
    query = query.where((row) => row.openedAt.gte(filters.from!));
  if (filters.to) query = query.where((row) => row.openedAt.lte(filters.to!));
  return query
    .orderBy([(row) => row.openedAt.desc(), (row) => row.id.desc()])
    .limit(limit)
    .offset((page - 1) * limit)
    .all();
};
export const closeShift = (
  id: string,
  tenantId: string,
  expectedCash: number,
  closingCash: number,
  closedById: string,
  notes?: string | null,
  client: Client = db,
) =>
  client.orm.public.Shift.whereUnique({ id, tenantId })
    .where({ status: "OPEN" })
    .update({
      status: "CLOSED",
      closedAt: new Date(),
      expectedCash,
      closingCash,
      closedById,
      ...(notes !== undefined && { notes }),
    });
