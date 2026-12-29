import "server-only";

import { db, type Tx } from "../../prisma/db";
import {
  advanceInvoiceSequence,
  createInvoiceSequence,
  findInvoiceSequence,
} from "../../repositories/core/counter.repo";
import AppError from "../../utils/error";
import { getFinancialYear as getFinancialYearInTimezone } from "../../lib/date";
import { withDbRetry } from "../../utils/db-retry";

/** India financial year (April through March), in YYYY-YY format. */
export const getFinancialYear = (
  date = new Date(),
  timeZone = "Asia/Kolkata",
) => getFinancialYearInTimezone(date, timeZone);

const formatInvoiceNumber = (storeCode: string, terminalCode: string, financialYear: string, next: number) => {
  const segment = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const store = segment(storeCode);
  const terminal = segment(terminalCode);
  if (store.length > 2 || terminal.length > 2 || store.length === 0 || terminal.length === 0) {
    throw new AppError("Store and terminal invoice codes must contain one or two letters or numbers", 409);
  }
  const prefix = `${store}${terminal}`;
  const fiscalYear = financialYear.replace("-", "").slice(-4);
  const sequenceWidth = 10 - prefix.length;
  if (next > 10 ** sequenceWidth - 1) throw new AppError("Invoice sequence is exhausted for this financial year", 409);
  return `${prefix}/${fiscalYear}/${String(next).padStart(sequenceWidth, "0")}`;
};

export const reserveInvoiceNumber = async (
  tx: Tx,
  terminalId: string,
  storeId: string,
  tenantId: string,
  date: Date,
) => {
  const terminal = await tx.orm.public.Terminal.where({ id: terminalId, storeId, isActive: true, deletedAt: null }).first();
  if (!terminal) throw new AppError("Active terminal not found", 404);
  const store = await tx.orm.public.Store.where({ id: storeId, tenantId, isActive: true, deletedAt: null }).first();
  if (!store) throw new AppError("Store not found", 404);
  const financialYear = getFinancialYear(date, store.timezone);
  const sequence = await findInvoiceSequence(terminalId, financialYear, tx);
  let next: number;
  if (!sequence) {
    await createInvoiceSequence(terminalId, storeId, tenantId, financialYear, tx);
    next = 1;
  } else {
    next = sequence.lastNumber + 1;
    const updated = await advanceInvoiceSequence(sequence.id, sequence.lastNumber, tx);
    if (!updated) throw new Error("Invoice sequence changed concurrently");
  }
  return formatInvoiceNumber(store.code, terminal.code, financialYear, next);
};

export const resolveActiveTerminal = async (tx: Tx, storeId: string, requestedTerminalId?: string) => {
  const terminals = await tx.orm.public.Terminal.where({ storeId, isActive: true, deletedAt: null }).all();
  const selected = requestedTerminalId
    ? terminals.find((terminal) => terminal.id === requestedTerminalId)
    : terminals.length === 1 ? terminals[0] : undefined;
  if (!selected) {
    throw new AppError(terminals.length > 1 ? "Select an active terminal for this sale" : "An active terminal is required for invoicing", 409);
  }
  return selected;
};

/** Atomically reserve the next invoice number for a terminal and financial year. */
export const createInvoiceNumber = async (
  terminalId: string,
  storeId: string,
  tenantId: string,
  date = new Date(),
  saleId: string,
) => {
  return withDbRetry(() => db.transaction(async (tx) => {
    const sale = await tx.orm.public.Sale.where({ id: saleId, tenantId, storeId }).first();
    if (!sale) throw new AppError("Sale not found", 404);
    if (sale.status !== "COMPLETED" && sale.status !== "PARTIALLY_REFUNDED") throw new AppError("Only completed sales can receive an invoice", 409);
    if (sale.invoiceNumber) return sale.invoiceNumber;
    const invoiceNumber = await reserveInvoiceNumber(tx, terminalId, storeId, tenantId, date);
    const assigned = await tx.orm.public.Sale.where({ id: saleId, tenantId, storeId, invoiceNumber: null }).update({ invoiceNumber });
    if (!assigned) throw new AppError("Invoice assignment changed concurrently", 409);
    return invoiceNumber;
  }, { isolationLevel: "Serializable" }));
};
