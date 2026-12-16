import "server-only";

import {
  findUnitById,
  findUnitsByTenantId,
  findUnitByCode,
  createUnit as createUnitRecord,
  updateUnit as updateUnitRecord,
  deleteUnit as deleteUnitRecord,
} from "../../repositories/catalog/unit.repo";

import { hasProductsUsingUnit } from "../../repositories/catalog/unit.repo";

import AppError from "../../utils/error";

import type {
  CreateUnitInput,
  UpdateUnitInput,
} from "../../validators/catalog/unit.schema";

export const getUnitsByTenantId = (tenantId: string) =>
  findUnitsByTenantId(tenantId);

export const getUnit = async (id: string, tenantId: string) => {
  const unit = await findUnitById(id, tenantId);

  if (!unit) {
    throw new AppError("Unit not found", 404);
  }

  return unit;
};

export const getUnitByCode = async (code: string, tenantId: string) => {
  const unit = await findUnitByCode(code, tenantId);

  if (!unit) {
    throw new AppError("Unit not found", 404);
  }

  return unit;
};

export const createUnit = async (
  data: CreateUnitInput,
  tenantId: string,
) => {
  const existingUnit = await findUnitByCode(data.code, tenantId);

  if (existingUnit) {
    throw new AppError("Unit code already exists", 409);
  }

  return createUnitRecord(data, tenantId);
};

export const updateUnit = async (
  id: string,
  tenantId: string,
  data: UpdateUnitInput,
) => {
  const unit = await findUnitById(id, tenantId);

  if (!unit) {
    throw new AppError("Unit not found", 404);
  }

  if (data.code && data.code !== unit.code) {
    const existingUnit = await findUnitByCode(data.code, tenantId);

    if (existingUnit) {
      throw new AppError("Unit code already exists", 409);
    }
  }

  return updateUnitRecord(id, tenantId, data);
};
export const deleteUnit = async (id: string, tenantId: string) => {
  const unit = await findUnitById(id, tenantId);

  if (!unit) {
    throw new AppError("Unit not found", 404);
  }

  const hasProducts = await hasProductsUsingUnit(id, tenantId);

  if (hasProducts) {
    throw new AppError("Cannot delete a unit assigned to products", 409);
  }

  return deleteUnitRecord(id, tenantId);
};
