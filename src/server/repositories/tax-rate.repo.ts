import "server-only";

import { db } from "../prisma/db";

export const findTaxRateById = async (id: string, tenantId: string) => {
  return db.orm.public.TaxRate.whereUnique({ id, tenantId }).first();
};

export const findTaxRatesByTenantId = async (tenantId: string) => {
  return db.orm.public.TaxRate.where({ tenantId }).all();
};

export const findTaxRateByName = async (name: string, tenantId: string) => {
  return db.orm.public.TaxRate.whereUnique({ tenantId, name }).first();
};

export const findTaxRatesByIds = async (ids: string[], tenantId: string) => {
  if (ids.length === 0) return [];

  const wanted = new Set(ids);
  const all = await db.orm.public.TaxRate.where({ tenantId }).all();

  return all.filter((t) => wanted.has(t.id));
};

export const findTaxRateByRateBps = async (
  rateBps: number,
  tenantId: string,
) => {
  return db.orm.public.TaxRate
    .where({ tenantId, rateBps })
    .all();
};

export const createTaxRate = async (
  data: {
    name: string;
    rateBps: number;
    isActive?: boolean;
  },
  tenantId: string,
) => {
  return db.orm.public.TaxRate.create({
    ...data,
    tenantId,
  });
};

export const updateTaxRate = async (
  id: string,
  tenantId: string,
  data: {
    name?: string;
    rateBps?: number;
    isActive?: boolean;
  },
) => {
  return db.orm.public.TaxRate
    .whereUnique({ id, tenantId })
    .update(data);
};

export const deleteTaxRate = async (id: string, tenantId: string) => {
  return db.orm.public.TaxRate
    .whereUnique({ id, tenantId })
    .delete();
};

export const hasProductsUsingTaxRate = async (
  taxRateId: string,
  tenantId: string,
) => {
  const products = await db.orm.public.Product
    .where({ taxRateId, tenantId })
    .all();

  return products.length > 0;
};
