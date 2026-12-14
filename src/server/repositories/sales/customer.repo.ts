import "server-only";
import { db } from "../../prisma/db";
import { or } from "@prisma/orm-postgres/orm-client";
import type { CreateCustomerInput } from "../../validators/sales/customer.schema";

export const findCustomersByTenant = async (tenantId: string, search?: string) => {
  let query = db.orm.public.Customer.where({ tenantId, deletedAt: null });
  if (search) {
    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    query = query.where((customer) => or(
      customer.name.ilike(pattern),
      customer.email.ilike(pattern),
      customer.phone.ilike(pattern),
    ));
  }
  return query.orderBy([(customer) => customer.name.asc(), (customer) => customer.id.asc()])
    .limit(100).all();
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
});
