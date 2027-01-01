import "server-only";

import { db } from "../prisma/db";
import { toMilli } from "../utils/decimal";

type SaleLineSnapshot = {
  id: string;
  quantity: string | number;
  lineTotal: number;
  taxAmount: number;
};

export type SaleReturnLineTotals = {
  quantityMilli: bigint;
  amount: number;
  taxAmount: number;
};

/** Reads first-class returns and includes older returns stored in audit metadata. */
export const getSaleReturnLineTotals = async (
  tenantId: string,
  saleIds: string[],
  lines: SaleLineSnapshot[],
  storeId?: string,
  dateRange?: { from?: Date; to?: Date },
): Promise<Map<string, SaleReturnLineTotals>> => {
  if (saleIds.length === 0 || lines.length === 0) return new Map();

  let returnQuery = db.orm.public.SaleReturn.where({ tenantId })
    .where((row) => row.saleId.in(saleIds));
  if (dateRange?.from) returnQuery = returnQuery.where((row) => row.createdAt.gte(dateRange.from!));
  if (dateRange?.to) returnQuery = returnQuery.where((row) => row.createdAt.lte(dateRange.to!));
  const returns = await returnQuery.all();
  const persistedLines = returns.length
    ? await db.orm.public.SaleReturnLine.where({ tenantId })
      .where((row) => row.saleReturnId.in(returns.map((item) => item.id)))
      .all()
    : [];
  const persistedClientIds = new Set(returns.map((item) => item.clientId));
  let legacyQuery = db.orm.public.AuditLog.where({
    tenantId,
    ...(storeId && { storeId }),
    action: "sale.return",
    entityType: "SaleReturn",
  }).where((row) => row.entityId.in(saleIds));
  if (dateRange?.from) legacyQuery = legacyQuery.where((row) => row.createdAt.gte(dateRange.from!));
  if (dateRange?.to) legacyQuery = legacyQuery.where((row) => row.createdAt.lte(dateRange.to!));
  const legacyRows = await legacyQuery.all();
  const saleIdSet = new Set(saleIds);
  const lineById = new Map(lines.map((line) => [line.id, line]));
  const events: {
    saleLineId: string;
    quantity: string | number;
    amount?: number;
    taxAmount?: number;
    createdAt: Date;
  }[] = [];

  for (const returnedLine of persistedLines) {
    const parent = returns.find((item) => item.id === returnedLine.saleReturnId);
    if (!parent) continue;
    events.push({
      saleLineId: returnedLine.saleLineId,
      quantity: String(returnedLine.quantity),
      amount: returnedLine.amount,
      taxAmount: returnedLine.taxAmount,
      createdAt: parent.createdAt,
    });
  }
  for (const row of legacyRows) {
    if (!row.entityId || !saleIdSet.has(row.entityId)) continue;
    const metadata = row.metadata as {
      clientId?: string;
      items?: { saleLineId: string; quantity: string | number; amount?: number; taxAmount?: number }[];
    } | null;
    if (metadata?.clientId && persistedClientIds.has(metadata.clientId)) continue;
    for (const item of metadata?.items ?? []) {
      events.push({ ...item, createdAt: row.createdAt });
    }
  }

  events.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const totals = new Map<string, SaleReturnLineTotals>();
  for (const event of events) {
    const line = lineById.get(event.saleLineId);
    if (!line) continue;
    const quantityMilli = toMilli(String(event.quantity));
    const previous = totals.get(event.saleLineId) ?? {
      quantityMilli: 0n,
      amount: 0,
      taxAmount: 0,
    };
    const cumulativeQuantity = previous.quantityMilli + quantityMilli;
    const lineQuantity = toMilli(String(line.quantity));
    const amount = event.amount ?? (cumulativeQuantity >= lineQuantity
      ? line.lineTotal - previous.amount
      : Number((BigInt(line.lineTotal) * cumulativeQuantity) / lineQuantity) - previous.amount);
    const taxAmount = event.taxAmount ?? (cumulativeQuantity >= lineQuantity
      ? line.taxAmount - previous.taxAmount
      : Number((BigInt(line.taxAmount) * cumulativeQuantity) / lineQuantity) - previous.taxAmount);
    totals.set(event.saleLineId, {
      quantityMilli: cumulativeQuantity,
      amount: previous.amount + amount,
      taxAmount: previous.taxAmount + taxAmount,
    });
  }
  return totals;
};
