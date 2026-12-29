import "server-only";
import type { Tx } from "../../prisma/db";
import AppError from "../../utils/error";

export async function assertCustomerCreditLimit(
  tx: Tx,
  tenantId: string,
  customerId: string,
  additionalCharge: number,
): Promise<void> {
  const customer = await tx.orm.public.Customer.where({ id: customerId, tenantId, deletedAt: null }).first();
  if (!customer) throw new AppError("Customer not found", 400);
  const ledger = await tx.orm.public.CustomerLedgerEntry.where({ tenantId, customerId }).all();
  const balance = ledger.reduce((sum, entry) => sum + entry.amount, 0);
  if (balance + additionalCharge > customer.creditLimit) {
    throw new AppError("Sale exceeds the customer's credit limit", 409);
  }
}
