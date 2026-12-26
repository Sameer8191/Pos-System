import "server-only";

import { db, type DbClient } from "../../prisma/db";

import type { CreatePaymentInput } from "../../validators/sales/payment.schema";

// Find payment using terminal-generated idempotency key.
// clientId is globally unique in the Payment model, so the caller must
// verify tenant/store ownership on the returned row.
export async function findPaymentByClientId(
  clientId: string, tenantId: string, storeId: string, client: DbClient = db,
) {
  return client.orm.public.Payment.where({ clientId, tenantId, storeId }).first();
}

export async function findPaymentById(
  id: string,
  tenantId: string,
  storeId: string,
  client: DbClient = db,
) {
  return client.orm.public.Payment.where({ id, tenantId, storeId }).first();
}

export async function findPaymentsBySaleId(
  saleId: string,
  tenantId: string,
  storeId: string,
  client: DbClient = db,
) {
  return client.orm.public.Payment.where({ saleId, tenantId, storeId })
    .orderBy([
      (payment) => payment.createdAt.asc(),
      (payment) => payment.id.asc(),
    ])
    .all();
}

// Tenant + store scoped sale lookup, used by both read and write paths.
export async function findSaleForPayment(
  saleId: string,
  tenantId: string,
  storeId: string,
  client: DbClient = db,
) {
  return client.orm.public.Sale.where({ id: saleId, tenantId, storeId }).first();
}

export async function createPayment(
  data: CreatePaymentInput,
  tenantId: string,
  storeId: string,
  terminalId?: string,
  client: DbClient = db,
) {
  return client.orm.public.Payment.create({
    clientId: data.clientId,
    tenantId,
    storeId,
    saleId: data.saleId,
    terminalId: terminalId ?? null,
    method: data.method,
    amount: data.amount,
    tendered: data.tendered ?? null,
    reference: data.reference ?? "",
  });
}

/**
 * Compare-and-set update: only writes if amountPaid is still the value the
 * caller read. Scoped by store as well as tenant. Returns the updated row,
 * or a falsy value if nothing matched (someone else changed the sale).
 */
export async function updateSaleAmountPaid(
  saleId: string,
  tenantId: string,
  storeId: string,
  expectedAmountPaid: number,
  newAmountPaid: number,
  client: DbClient = db,
) {
  return client.orm.public.Sale.where({
    id: saleId,
    tenantId,
    storeId,
    amountPaid: expectedAmountPaid,
  }).update({ amountPaid: newAmountPaid });
}
