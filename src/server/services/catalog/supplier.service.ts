import "server-only";

import {
  createSupplier as createSupplierRecord,
  deleteSupplier as deleteSupplierRecord,
  findSupplierById,
  findSupplierByName,
  findSuppliers,
  updateSupplier as updateSupplierRecord,
} from "../../repositories/catalog/supplier.repo";
import type {
  CreateSupplierInput,
  SupplierQueryInput,
  UpdateSupplierInput,
} from "../../validators/catalog/supplier.schema";
import AppError from "../../utils/error";
import { withDbErrors } from "../../utils/prisma-error";

export const listSuppliers = (
  tenantId: string,
  query: Partial<SupplierQueryInput> = {},
) => findSuppliers(tenantId, query);

export const getSupplier = async (id: string, tenantId: string) => {
  const supplier = await findSupplierById(id, tenantId);
  if (!supplier) throw new AppError("Supplier not found", 404);
  return supplier;
};

export const createSupplier = async (
  data: CreateSupplierInput,
  tenantId: string,
) => {
  const name = data.name.trim();
  if (await findSupplierByName(name, tenantId)) {
    throw new AppError("Supplier name already exists", 409);
  }
  return withDbErrors(() => createSupplierRecord({ ...data, name, tenantId }));
};

export const updateSupplier = async (
  id: string,
  tenantId: string,
  data: UpdateSupplierInput,
) => {
  const supplier = await getSupplier(id, tenantId);
  if (data.name && data.name.trim() !== supplier.name) {
    if (await findSupplierByName(data.name.trim(), tenantId)) {
      throw new AppError("Supplier name already exists", 409);
    }
  }
  const updated = await withDbErrors(() =>
    updateSupplierRecord(id, tenantId, {
      ...data,
      ...(data.name !== undefined && { name: data.name.trim() }),
    }),
  );
  if (!updated) throw new AppError("Supplier not found", 404);
  return updated;
};

export const deleteSupplier = async (id: string, tenantId: string) => {
  await getSupplier(id, tenantId);
  const deleted = await withDbErrors(() => deleteSupplierRecord(id, tenantId));
  if (!deleted) throw new AppError("Supplier not found", 404);
  return deleted;
};
