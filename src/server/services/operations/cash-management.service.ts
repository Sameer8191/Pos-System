import "server-only";

import { db } from "../../prisma/db";
import {
  createCashTransaction,
  findCashTransactionById,
  findCashTransactionByIdempotencyKey,
  findCashTransactions,
} from "../../repositories/operations/cash-transaction.repo";
import { findActiveStoreByIdForTenant } from "../../repositories/core/store.repo";
import type {
  CashMovementInput,
  CashTransactionQueryInput,
} from "../../validators/operations/cash-management.schema";
import AppError from "../../utils/error";
import { withDbErrors } from "../../utils/prisma-error";
import { withDbRetry } from "../../utils/db-retry";
import { lockOpenShiftByStore } from "../../repositories/operations/shift.repo";

const assertStore = async (storeId: string, tenantId: string) => {
  if (!(await findActiveStoreByIdForTenant(storeId, tenantId))) {
    throw new AppError("Store not found", 404);
  }
};

export const getCashTransaction = async (id: string, tenantId: string) => {
  const transaction = await findCashTransactionById(tenantId, id);
  if (!transaction) throw new AppError("Cash transaction not found", 404);
  return transaction;
};

export const listCashTransactions = async (
  tenantId: string,
  query: Partial<CashTransactionQueryInput> = {},
) => {
  if (query.storeId) await assertStore(query.storeId, tenantId);
  return findCashTransactions(tenantId, query);
};

export const recordCashMovement = async (
  data: CashMovementInput,
  tenantId: string,
  actorId: string,
) => {
  await assertStore(data.storeId, tenantId);
  const amount = data.direction === "OUT" ? -data.amount : data.amount;
  const idempotencyKey = `manual-cash:${data.clientRef}`;

  return withDbErrors(() =>
    withDbRetry(() =>
      db.transaction(
        async (tx) => {
          const existing = await findCashTransactionByIdempotencyKey(
            tenantId,
            idempotencyKey,
            tx,
          );
          if (existing) {
            const matches =
              existing.storeId === data.storeId &&
              existing.actorId === actorId &&
              existing.amount === amount &&
              existing.method === data.method &&
              existing.note === (data.note ?? null);
            if (!matches) {
              throw new AppError(
                "Cash movement reference has already been used",
                409,
              );
            }
            return existing;
          }

          const shift = await lockOpenShiftByStore(tenantId, data.storeId, tx);
          if (!shift) throw new AppError("An open shift is required for cash movements", 409);

          const transaction = await createCashTransaction(
            {
              tenantId,
              storeId: data.storeId,
              actorId,
              shiftId: shift.id,
              amount,
              method: data.method,
              sourceType: "MANUAL_CASH_MOVEMENT",
              sourceId: data.clientRef,
              idempotencyKey,
              note: data.note,
            },
            tx,
          );

          await tx.orm.public.AuditLog.create({
            tenantId,
            storeId: data.storeId,
            userId: actorId,
            deviceId: null,
            action: "cash.movement_recorded",
            entityType: "CashTransaction",
            entityId: transaction.id,
            idempotencyKey,
            metadata: {
              direction: data.direction,
              amount: data.amount,
              method: data.method,
            },
            ipAddress: null,
          });
          return transaction;
        },
        { isolationLevel: "Serializable" },
      ),
    ),
  );
};
