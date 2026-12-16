import "server-only";

import {
  findCategoryById,
  findCategoriesByTenantId,
  findCategoryByName,
  createCategory as createCategoryRecord,
  updateCategory as updateCategoryRecord,
  deleteCategory as deleteCategoryRecord,
} from "../../repositories/catalog/category.repo";

import type {
  CreateCategoryInput,
  UpdateCategoryInput,
} from "../../validators/catalog/category.schema";

import AppError from "../../utils/error";

export const getCategoriesByTenantId = (tenantId: string) =>
  findCategoriesByTenantId(tenantId);

export const getCategory = async (id: string, tenantId: string) => {
  const category = await findCategoryById(id, tenantId);

  if (!category) {
    throw new AppError("Category not found", 404);
  }

  return category;
};

export const getCategoryByName = async (name: string, tenantId: string) => {
  const category = await findCategoryByName(name, tenantId);

  if (!category) {
    throw new AppError("Category not found", 404);
  }

  return category;
};

export const createCategory = async (
  data: CreateCategoryInput,
  tenantId: string,
) => {
  const existingCategory = await findCategoryByName(data.name, tenantId);

  if (existingCategory) {
    throw new AppError("Category already exists", 409);
  }

  return createCategoryRecord(data, tenantId);
};

export const updateCategory = async (
  id: string,
  tenantId: string,
  data: UpdateCategoryInput,
) => {
  const category = await findCategoryById(id, tenantId);

  if (!category) {
    throw new AppError("Category not found", 404);
  }

  if (data.name && data.name !== category.name) {
    const existingCategory = await findCategoryByName(data.name, tenantId);

    if (existingCategory) {
      throw new AppError("Category already exists", 409);
    }
  }

  return updateCategoryRecord(id, tenantId, data);
};

export const deleteCategory = async (id: string, tenantId: string) => {
  const category = await findCategoryById(id, tenantId);

  if (!category) {
    throw new AppError("Category not found", 404);
  }

  return deleteCategoryRecord(id, tenantId);
};
