import "server-only";
import { createCustomerRecord, findCustomersByTenant } from "../../repositories/sales/customer.repo";
import type { CreateCustomerInput } from "../../validators/sales/customer.schema";

export const listCustomers = (tenantId: string, search?: string) =>
  findCustomersByTenant(tenantId, search?.trim() || undefined);

export const createCustomer = (data: CreateCustomerInput, tenantId: string) =>
  createCustomerRecord(data, tenantId);
