import "server-only";
import { db } from "../../prisma/db";
import { or } from "@prisma/orm-postgres/orm-client";
import type { CreateCustomerInput, UpdateCustomerInput } from "../../validators/sales/customer.schema";

export const findCustomersByTenant = async (tenantId: string, search?: string, page = 1, limit = 10) => {
  let query = db.orm.public.Customer.where({ tenantId, deletedAt: null });
  if (search) {
    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    query = query.where((customer) => or(
      customer.name.ilike(pattern),
      customer.email.ilike(pattern),
      customer.phone.ilike(pattern),
    ));
  }
  const [items, count] = await Promise.all([
    query.orderBy([(customer) => customer.name.asc(), (customer) => customer.id.asc()])
      .limit(limit).offset((page - 1) * limit).all(),
    query.aggregate((aggregate) => ({ total: aggregate.count() })),
  ]);
  return { items, total: count.total };
};

export const createCustomerRecord = (
  data: CreateCustomerInput,
  tenantId: string,
) => db.orm.public.Customer.create({
  ...data,
  tenantId,
  email: data.email ?? null,
  phone: data.phone ?? null,
  address: data.address ?? null,
  whatsappReceiptOptInAt: data.whatsappReceiptOptIn ? new Date() : null,
});

export const findCustomerById = (id: string, tenantId: string) =>
  db.orm.public.Customer.where({ id, tenantId, deletedAt: null }).first();

export const updateCustomerRecord = (id: string, tenantId: string, data: UpdateCustomerInput) =>
  db.orm.public.Customer.whereUnique({ id, tenantId }).update({
    ...data,
    ...(data.whatsappReceiptOptIn !== undefined
      ? { whatsappReceiptOptInAt: data.whatsappReceiptOptIn ? new Date() : null }
      : {}),
  });
