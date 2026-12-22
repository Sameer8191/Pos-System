import "server-only";

import { db } from "../../prisma/db";
import {
  advanceInvoiceSequence,
  createInvoiceSequence,
  findInvoiceSequence,
} from "../../repositories/core/counter.repo";
import AppError from "../../utils/error";
import { getFinancialYear as getFinancialYearInTimezone } from "../../lib/date";
import { withDbRetry } from "../../utils/db-retry";

const dbErrorCode = (error: unknown) => {
  const value = error as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = value?.code ?? value?.cause?.code;
  return typeof code === "string" ? code : undefined;
};

/** India financial year (April through March), in YYYY-YY format. */
export const getFinancialYear = (
  date = new Date(),
  timeZone = "Asia/Kolkata",
) => getFinancialYearInTimezone(date, timeZone);

/** Atomically reserve the next invoice number for a terminal and financial year. */
export const createInvoiceNumber = async (
  terminalId: string,
  storeId: string,
  tenantId: string,
  date = new Date(),
  saleId?: string,
) => {
  const terminal = await db.orm.public.Terminal.where({
    id: terminalId,
    storeId,
    isActive: true,
    deletedAt: null,
  }).first();
  if (!terminal) throw new AppError("Active terminal not found", 404);

  const store = await db.orm.public.Store.where({
    id: storeId,
    tenantId,
    isActive: true,
    deletedAt: null,
  }).first();
  if (!store) throw new AppError("Store not found", 404);

  const financialYear = getFinancialYear(date, store.timezone);
  let number: number | undefined;
  let persistedNumber: string | undefined;
  const segment = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  for (let attempt = 0; attempt < 4 && number === undefined && !persistedNumber; attempt++) {
    try {
      const result = await withDbRetry(() => db.transaction(async (tx) => {
        if (saleId) {
          const sale = await tx.orm.public.Sale.where({ id: saleId, tenantId, storeId }).first();
          if (!sale) throw new AppError("Sale not found", 404);
          if (sale.invoiceNumber) return { number: undefined, invoiceNumber: sale.invoiceNumber };
        }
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
        const invoiceNumber = `${segment(store.code)}-${segment(terminal.code)}-${financialYear}-${String(next).padStart(4, "0")}`;
        if (saleId) {
          const assigned = await tx.orm.public.Sale.where({
            id: saleId, tenantId, storeId, invoiceNumber: null,
          }).update({ invoiceNumber });
          if (!assigned) throw new Error("Invoice assignment changed concurrently");
        }
        return { number: next, invoiceNumber };
      }, { isolationLevel: "Serializable" }));
      number = result.number;
      persistedNumber = result.invoiceNumber;
    } catch (error) {
      const code = dbErrorCode(error);
      if (attempt === 3 || (code && !["40001", "40P01", "23505", "P2034", "P2002"].includes(code))) {
        throw error;
      }
    }
  }
  if (persistedNumber) return persistedNumber;
  if (number === undefined) throw new AppError("Could not reserve invoice number", 409);

  return `${segment(store.code)}-${segment(terminal.code)}-${financialYear}-${String(number).padStart(4, "0")}`;
};
