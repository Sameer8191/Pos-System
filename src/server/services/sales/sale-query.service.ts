import "server-only";
import { or } from "@prisma/orm-postgres/orm-client";
import { db } from "../../prisma/db";
import type { SaleListQueryInput } from "../../validators/sales/sale-query.schema";

const DEFAULT_HISTORY_STATUSES = [
  "COMPLETED",
  "CANCELLED",
  "VOID",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
] as const;

export const listSales = async (
  tenantId: string,
  query: SaleListQueryInput,
) => {
  let salesQuery = db.orm.public.Sale.where({
    tenantId,
    storeId: query.storeId,
    ...(query.customerId ? { customerId: query.customerId } : {}),
    ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
  });

  salesQuery = query.status
    ? salesQuery.where({ status: query.status })
    : salesQuery.where((sale) => sale.status.in([...DEFAULT_HISTORY_STATUSES]));

  if (query.from) {
    const from = new Date(query.from);
    salesQuery = salesQuery.where((sale) => sale.createdAt.gte(from));
  }
  if (query.to) {
    const to = new Date(query.to);
    salesQuery = salesQuery.where((sale) => sale.createdAt.lte(to));
  }
  if (query.search) {
    const search = query.search;
    const pattern = `%${search.replace(/[\\%_]/g, "\\$&")}%`;
    salesQuery = salesQuery.where((sale) => or(
      sale.id.eq(search),
      sale.invoiceNumber.ilike(pattern),
    ));
  }

  const skip = (query.page - 1) * query.limit;
  const [sales, count] = await Promise.all([
    salesQuery
      .orderBy([(sale) => sale.createdAt.desc(), (sale) => sale.id.desc()])
      .limit(query.limit)
      .offset(skip)
      .all(),
    salesQuery.aggregate((aggregate) => ({ total: aggregate.count() })),
  ]);

  const customerIds = [...new Set(sales.flatMap((sale) => sale.customerId ? [sale.customerId] : []))];
  const cashierIds = [...new Set(sales.map((sale) => sale.cashierId))];
  const [customers, cashiers] = await Promise.all([
    customerIds.length
      ? db.orm.public.Customer.where({ tenantId }).where((customer) => customer.id.in(customerIds)).select("id", "name").all()
      : Promise.resolve([]),
    cashierIds.length
      ? db.orm.public.User.where({ tenantId }).where((user) => user.id.in(cashierIds)).select("id", "name").all()
      : Promise.resolve([]),
  ]);
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  const cashierById = new Map(cashiers.map((cashier) => [cashier.id, cashier]));

  return {
    items: sales.map((sale) => ({
      ...sale,
      customer: sale.customerId ? customerById.get(sale.customerId) ?? null : null,
      cashier: cashierById.get(sale.cashierId) ?? null,
    })),
    pagination: {
      page: query.page,
      limit: query.limit,
      total: count.total,
      totalPages: Math.ceil(count.total / query.limit),
    },
  };
};
