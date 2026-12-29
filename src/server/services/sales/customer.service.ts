import "server-only";
import { createCustomerRecord, findCustomerById, findCustomersByTenant, updateCustomerRecord } from "../../repositories/sales/customer.repo";
import type { CreateCustomerInput, UpdateCustomerInput } from "../../validators/sales/customer.schema";
import AppError from "../../utils/error";

export const listCustomers = (tenantId: string, search?: string, page = 1, limit = 10) =>
  findCustomersByTenant(tenantId, search?.trim() || undefined, page, limit);

export const createCustomer = (data: CreateCustomerInput, tenantId: string) =>
  createCustomerRecord(data, tenantId);

export const updateCustomer = async (id: string, tenantId: string, data: UpdateCustomerInput) => {
  const existing = await findCustomerById(id, tenantId);
  if (!existing) throw new AppError("Customer not found", 404);
  const email = data.email === undefined ? existing.email : data.email;
  const phone = data.phone === undefined ? existing.phone : data.phone;
  const whatsappReceiptOptIn = data.whatsappReceiptOptIn ?? existing.whatsappReceiptOptIn;
  if (!email && !phone) throw new AppError("A customer must have an email or phone number", 400);
  if (whatsappReceiptOptIn && !phone) throw new AppError("A customer mobile number is required for WhatsApp receipts", 400);
  return updateCustomerRecord(id, tenantId, data);
};
