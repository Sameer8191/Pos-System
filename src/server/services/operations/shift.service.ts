import "server-only";

import { db } from "../../prisma/db";
import type { Tx } from "../../prisma/db";
import {
  closeShift as closeShiftRecord,
  createShift,
  findOpenShiftByStore,
  findShiftById,
  findShifts,
} from "../../repositories/operations/shift.repo";
import { findCashTransactions } from "../../repositories/operations/cash-transaction.repo";
import { findActiveStoreByIdForTenant } from "../../repositories/core/store.repo";
import type {
  CloseShiftInput,
  OpenShiftInput,
  ShiftQueryInput,
} from "../../validators/operations/shift.schema";
import AppError from "../../utils/error";
import { withDbErrors } from "../../utils/prisma-error";
import { withDbRetry } from "../../utils/db-retry";

const assertStore = async (storeId: string, tenantId: string) => {
  if (!(await findActiveStoreByIdForTenant(storeId, tenantId))) {
    throw new AppError("Store not found", 404);
  }
};

export const getShift = async (id: string, tenantId: string) => {
  const shift = await findShiftById(id, tenantId);
  if (!shift) throw new AppError("Shift not found", 404);
  return shift;
};

export const listShifts = async (
  tenantId: string,
  query: Partial<ShiftQueryInput> = {},
) => {
  if (query.storeId) await assertStore(query.storeId, tenantId);
  return findShifts(tenantId, query);
};

export const openShift = async (
  data: OpenShiftInput,
  tenantId: string,
  actorId: string,
) => {
  await assertStore(data.storeId, tenantId);

  return withDbErrors(() =>
    withDbRetry(() =>
      db.transaction(async (tx) => {
        const open = await findOpenShiftByStore(tenantId, data.storeId, tx);
        if (open) throw new AppError("A shift is already open for this store", 409);

        const shift = await createShift({
          tenantId,
          storeId: data.storeId,
          openedById: actorId,
          openingCash: data.openingCash,
          notes: data.notes,
        }, tx);
        await tx.orm.public.AuditLog.create({
          tenantId,
          storeId: data.storeId,
          userId: actorId,
          deviceId: null,
          action: "shift.opened",
          entityType: "Shift",
          entityId: shift.id,
          metadata: { openingCash: data.openingCash },
          ipAddress: null,
        });
        return shift;
      }, { isolationLevel: "Serializable" }),
    ),
  );
};

const calculateExpectedCash = async (
  tenantId: string,
  storeId: string,
  openedAt: Date,
  closedAt: Date,
  tx: Tx,
) => {
  let page = 1;
  let expectedCash = 0;
  while (true) {
    const transactions = await findCashTransactions(
      tenantId,
      { storeId, from: openedAt, to: closedAt, page, limit: 100 },
      tx,
    );
    for (const transaction of transactions) {
      if (transaction.method === "CASH") expectedCash += transaction.amount;
    }
    if (transactions.length < 100) break;
    page++;
  }
  return expectedCash;
};

export const closeShift = async (
  id: string,
  tenantId: string,
  actorId: string,
  data: CloseShiftInput,
) => {
  const shift = await getShift(id, tenantId);
  if (shift.status !== "OPEN") throw new AppError("Shift is already closed", 409);
  await assertStore(shift.storeId, tenantId);

  return withDbErrors(() =>
    withDbRetry(() =>
      db.transaction(async (tx) => {
        const closedAt = new Date();
        const movementTotal = await calculateExpectedCash(
          tenantId,
          shift.storeId,
          shift.openedAt,
          closedAt,
          tx,
        );
        const expectedCash = shift.openingCash + movementTotal;
        if (!Number.isSafeInteger(expectedCash) || expectedCash < 0) {
          throw new AppError("Expected cash is outside the supported range", 409);
        }
        const closed = await closeShiftRecord(
          id,
          tenantId,
          expectedCash,
          data.closingCash,
          actorId,
          data.notes,
          tx,
        );
        if (!closed) throw new AppError("Shift was already closed", 409);
        await tx.orm.public.AuditLog.create({
          tenantId,
          storeId: shift.storeId,
          userId: actorId,
          deviceId: null,
          action: "shift.closed",
          entityType: "Shift",
          entityId: id,
          metadata: { expectedCash, closingCash: data.closingCash },
          ipAddress: null,
        });
        return closed;
      }, { isolationLevel: "Serializable" }),
    ),
  );
};
