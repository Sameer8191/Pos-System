import "server-only";
import { createCustomerRecord, findCustomersByTenant } from "../../repositories/sales/customer.repo";
import type { CreateCustomerInput } from "../../validators/sales/customer.schema";

export const listCustomers = (tenantId: string, search?: string, page = 1, limit = 10) =>
  findCustomersByTenant(tenantId, search?.trim() || undefined, page, limit);

export const createCustomer = (data: CreateCustomerInput, tenantId: string) =>
  createCustomerRecord(data, tenantId);
