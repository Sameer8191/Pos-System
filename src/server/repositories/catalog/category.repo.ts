import "server-only";

import { db } from "../../prisma/db";

import type {
  CreateCategoryInput,
  UpdateCategoryInput,
} from "../../validators/catalog/category.schema";

// Find category by ID within a tenant
export const findCategoriesByTenantId = async (tenantId: string) => {
  return db.orm.public.Category.where({ tenantId, deletedAt: null }).all();
};

// Active (non-deleted) categories matching the given IDs.
export const findCategoriesByIds = async (ids: string[], tenantId: string) => {
  if (ids.length === 0) return [];

  return db.orm.public.Category
    .where({ tenantId, deletedAt: null })
    .where((c) => c.id.in(ids))
    .all();
};

export const findCategoryById = async (id: string, tenantId: string) => {
  const category = await db.orm.public.Category.whereUnique({
    id,
    tenantId,
  }).first();

  if (!category || category.deletedAt !== null) {
    return null;
  }

  return category;
};

// Find category by name within a tenant
export const findCategoryByName = async (name: string, tenantId: string) => {
  const category = await db.orm.public.Category.whereUnique({
    tenantId,
    name,
  }).first();

  if (!category || category.deletedAt !== null) {
    return null;
  }

  return category;
};

// Create category
export const createCategory = async (
  data: CreateCategoryInput,
  tenantId: string,
) => {
  return db.orm.public.Category.create({
    ...data,
    tenantId,
  });
};

// Update category
export const updateCategory = async (
  id: string,
  tenantId: string,
  data: UpdateCategoryInput,
) => {
  const category = await findCategoryById(id, tenantId);

  if (!category) {
    return null;
  }

  return db.orm.public.Category.whereUnique({
    id,
    tenantId,
  }).update(data);
};

// Soft delete category
export const deleteCategory = async (id: string, tenantId: string) => {
  const category = await findCategoryById(id, tenantId);

  if (!category) {
    return null;
  }

  return db.orm.public.Category.whereUnique({
    id,
    tenantId,
  }).update({
    // The database uniqueness constraint includes soft-deleted categories.
    // Rename the tombstone so the name can be reused by a new active row.
    name: `${category.name}~del~${id.slice(-6)}`,
    deletedAt: new Date(),
  });
};
