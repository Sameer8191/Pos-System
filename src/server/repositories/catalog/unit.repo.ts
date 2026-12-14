import "server-only";

import { db } from "../../prisma/db";

export const findUnitById = async (id: string, tenantId: string) => {
  return db.orm.public.Unit.whereUnique({ id, tenantId }).first();
};

export const findUnitsByIds = async (ids: string[], tenantId: string) => {
  if (ids.length === 0) return [];

  return db.orm.public.Unit
    .where({ tenantId })
    .where((u) => u.id.in(ids))
    .all();
};

export const findUnitsByTenantId = async (tenantId: string) => {
  return db.orm.public.Unit.where({ tenantId }).all();
};

export const findUnitByCode = async (code: string, tenantId: string) => {
  return db.orm.public.Unit.whereUnique({ tenantId, code }).first();
};

export const createUnit = async (
  data: {
    name: string;
    code: string;
    allowDecimal?: boolean;
  },
  tenantId: string,
) => {
  return db.orm.public.Unit.create({
    ...data,
    tenantId,
  });
};

export const updateUnit = async (
  id: string,
  tenantId: string,
  data: {
    name?: string;
    code?: string;
    allowDecimal?: boolean;
  },
) => {
  return db.orm.public.Unit.whereUnique({ id, tenantId }).update(data);
};

export const deleteUnit = async (id: string, tenantId: string) => {
  return db.orm.public.Unit.whereUnique({ id, tenantId }).delete();
};

export const hasProductsUsingUnit = async (unitId: string, tenantId: string) => {
  const product = await db.orm.public.Product
    .where({ unitId, tenantId })
    .first();

  return product !== null;
};
