import "server-only";

import { db } from "../prisma/db";
import {
  advanceInvoiceSequence,
  createInvoiceSequence,
  findInvoiceSequence,
} from "../repositories/counter.repo";
import AppError from "../utils/error";

const dbErrorCode = (error: unknown) => {
  const value = error as { code?: unknown; cause?: { code?: unknown } } | null;
  const code = value?.code ?? value?.cause?.code;
  return typeof code === "string" ? code : undefined;
};

/** India financial year (April through March), in YYYY-YY format. */
export const getFinancialYear = (date = new Date()) => {
  const indiaDate = new Date(date.getTime() + 330 * 60_000);
  const year = indiaDate.getUTCFullYear();
  const startYear = indiaDate.getUTCMonth() >= 3 ? year : year - 1;
  return `${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`;
};

/** Atomically reserve the next invoice number for a terminal and financial year. */
export const createInvoiceNumber = async (
  terminalId: string,
  storeId: string,
  tenantId: string,
  date = new Date(),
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

  const financialYear = getFinancialYear(date);
  let number: number | undefined;
  for (let attempt = 0; attempt < 4 && number === undefined; attempt++) {
    try {
      number = await db.transaction(async (tx) => {
        const sequence = await findInvoiceSequence(terminalId, financialYear, tx);
        if (!sequence) {
          await createInvoiceSequence(terminalId, financialYear, tx);
          return 1;
        }
        const next = sequence.lastNumber + 1;
        const updated = await advanceInvoiceSequence(
          sequence.id,
          sequence.lastNumber,
          tx,
        );
        if (!updated) throw new Error("Invoice sequence changed concurrently");
        return next;
      }, { isolationLevel: "Serializable" });
    } catch (error) {
      const code = dbErrorCode(error);
      if (attempt === 3 || (code && !["40001", "40P01", "23505", "P2034", "P2002"].includes(code))) {
        throw error;
      }
    }
  }
  if (number === undefined) throw new AppError("Could not reserve invoice number", 409);

  const segment = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return `${segment(store.code)}-${segment(terminal.code)}-${financialYear}-${String(number).padStart(4, "0")}`;
};
