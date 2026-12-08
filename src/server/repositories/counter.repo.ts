import "server-only";

import { db, type DbClient } from "../prisma/db";

export const findInvoiceSequence = (
  terminalId: string,
  financialYear: string,
  client: DbClient = db,
) =>
  client.orm.public.InvoiceSequence.whereUnique({
    terminalId,
    financialYear,
  }).first();

export const createInvoiceSequence = (
  terminalId: string,
  financialYear: string,
  client: DbClient = db,
) =>
  client.orm.public.InvoiceSequence.create({
    terminalId,
    financialYear,
    lastNumber: 1,
  });

export const advanceInvoiceSequence = (
  id: string,
  expectedNumber: number,
  client: DbClient = db,
) =>
  client.orm.public.InvoiceSequence
    .where({ id, lastNumber: expectedNumber })
    .update({ lastNumber: expectedNumber + 1 });
