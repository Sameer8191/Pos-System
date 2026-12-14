import "server-only";

import { db, type DbClient } from "../../prisma/db";
import type { Tx } from "../../prisma/db";
import type { LedgerReason } from "../../validators/inventory/inventory.schema";

export const createLedgerEntry = async (
  data: {
    storeId: string;
    productId: string;
    quantityDelta: string;
    reason: LedgerReason;
    note?: string;
    unitCost?: number;
    clientRef?: string;
    occurredAt?: Date;
    actorId: string;
    saleId?: string;
  },
  tenantId: string,
  tx: Tx,
) => {
  return tx.orm.public.StockLedger.create({ ...data, tenantId });
};

// Ledger rows already stored for these idempotency keys.
export const findLedgerByClientRefs = async (
  clientRefs: string[],
  tenantId: string,
) => {
  if (clientRefs.length === 0) return [];

  return db.orm.public.StockLedger
    .where({ tenantId })
    .where((r) => r.clientRef.in(clientRefs))
    .all();
};

export type LedgerFilters = {
  storeId?: string;
  productId?: string;
  reason?: LedgerReason;
  from?: Date;
  to?: Date;
};

// Paged history, newest first. Date bounds filter on occurredAt.
export const findLedgerPage = async (
  tenantId: string,
  filters: LedgerFilters,
  { skip, take }: { skip: number; take: number },
) => {
  let query = db.orm.public.StockLedger.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
    ...(filters.productId && { productId: filters.productId }),
    ...(filters.reason && { reason: filters.reason }),
  });

  const { from, to } = filters;
  if (from) query = query.where((r) => r.occurredAt.gte(from));
  if (to) query = query.where((r) => r.occurredAt.lte(to));

  const [items, count] = await Promise.all([
    query
      .orderBy([(r) => r.occurredAt.desc(), (r) => r.id.desc()])
      .limit(take)
      .offset(skip)
      .all(),
    query.aggregate((a) => ({ total: a.count() })),
  ]);

  return { items, total: count.total };
};

// Equality filters go to the DB. Date filtering and sorting happen in the
// service. Move them here if your ORM supports range queries and orderBy.
export const findLedgerEntries = async (
  tenantId: string,
  filters: { storeId?: string; productId?: string; reason?: LedgerReason } = {},
  client: DbClient = db,
) => {
  return client.orm.public.StockLedger
    .where({
      tenantId,
      ...(filters.storeId && { storeId: filters.storeId }),
      ...(filters.productId && { productId: filters.productId }),
      ...(filters.reason && { reason: filters.reason }),
    })
    .all();
};
