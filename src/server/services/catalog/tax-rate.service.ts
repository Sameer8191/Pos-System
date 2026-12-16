import "server-only";

import {
  findTaxRateById,
  findTaxRatesByTenantId,
  findTaxRateByName,
  createTaxRate as createTaxRateRecord,
  updateTaxRate as updateTaxRateRecord,
  deleteTaxRate as deleteTaxRateRecord,
  hasProductsUsingTaxRate,
} from "../../repositories/catalog/tax-rate.repo";

import AppError from "../../utils/error";

import type {
  CreateTaxRateInput,
  UpdateTaxRateInput,
} from "../../validators/catalog/tax-rate.schema";

export const getTaxRatesByTenantId = (tenantId: string) =>
  findTaxRatesByTenantId(tenantId);

export const getTaxRate = async (id: string, tenantId: string) => {
  const taxRate = await findTaxRateById(id, tenantId);

  if (!taxRate) {
    throw new AppError("Tax rate not found", 404);
  }

  return taxRate;
};

export const getTaxRateByName = async (name: string, tenantId: string) => {
  const taxRate = await findTaxRateByName(name, tenantId);

  if (!taxRate) {
    throw new AppError("Tax rate not found", 404);
  }

  return taxRate;
};

export const createTaxRate = async (
  data: CreateTaxRateInput,
  tenantId: string,
) => {
  const existingTaxRate = await findTaxRateByName(data.name, tenantId);

  if (existingTaxRate) {
    throw new AppError("Tax rate name already exists", 409);
  }

  return createTaxRateRecord(data, tenantId);
};

export const updateTaxRate = async (
  id: string,
  tenantId: string,
  data: UpdateTaxRateInput,
) => {
  const taxRate = await findTaxRateById(id, tenantId);

  if (!taxRate) {
    throw new AppError("Tax rate not found", 404);
  }

  if (data.name && data.name !== taxRate.name) {
    const existingTaxRate = await findTaxRateByName(data.name, tenantId);

    if (existingTaxRate) {
      throw new AppError("Tax rate name already exists", 409);
    }
  }

  return updateTaxRateRecord(id, tenantId, data);
};

export const deleteTaxRate = async (id: string, tenantId: string) => {
  const taxRate = await findTaxRateById(id, tenantId);

  if (!taxRate) {
    throw new AppError("Tax rate not found", 404);
  }

  if (taxRate.rateBps === 0) {
    throw new AppError("The 0% GST rate cannot be deleted", 409);
  }

  const hasProducts = await hasProductsUsingTaxRate(id, tenantId);

  if (hasProducts) {
    throw new AppError("Cannot delete a tax rate assigned to products", 409);
  }

  return deleteTaxRateRecord(id, tenantId);
};
