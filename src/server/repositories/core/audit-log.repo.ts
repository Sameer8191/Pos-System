import "server-only";

import { db, type DbClient } from "../../prisma/db";
import type { Tx } from "../../prisma/db";
import type { FieldInputTypes } from "../../prisma/contract.d";

type AuditLogClient = DbClient | Tx;

export type CreateAuditLogInput = {
  tenantId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  idempotencyKey?: string | null;
  metadata?: FieldInputTypes["public"]["AuditLog"]["metadata"];
  ipAddress?: string | null;
  storeId?: string | null;
  userId?: string | null;
  deviceId?: string | null;
};

// Audit records are append-only. Callers may pass a transaction so the log
// entry commits or rolls back with the action it records.
export const createAuditLog = (
  data: CreateAuditLogInput,
  client: AuditLogClient = db,
) =>
  client.orm.public.AuditLog.create({
    ...data,
    entityId: data.entityId ?? null,
    idempotencyKey: data.idempotencyKey ?? null,
    metadata: data.metadata ?? null,
    ipAddress: data.ipAddress ?? null,
    storeId: data.storeId ?? null,
    userId: data.userId ?? null,
    deviceId: data.deviceId ?? null,
  });

export type AuditLogFilters = {
  storeId?: string;
  userId?: string;
  deviceId?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  from?: Date;
  to?: Date;
};

// Tenant-scoped history, newest first. Tenant scope is mandatory to keep
// reads aligned with the repository's multi-tenant access pattern.
export const findAuditLogPage = async (
  tenantId: string,
  filters: AuditLogFilters = {},
  { skip, take }: { skip: number; take: number },
  client: AuditLogClient = db,
) => {
  let query = client.orm.public.AuditLog.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
    ...(filters.userId && { userId: filters.userId }),
    ...(filters.deviceId && { deviceId: filters.deviceId }),
    ...(filters.action && { action: filters.action }),
    ...(filters.entityType && { entityType: filters.entityType }),
    ...(filters.entityId && { entityId: filters.entityId }),
  });

  const { from, to } = filters;
  if (from) query = query.where((row) => row.createdAt.gte(from));
  if (to) query = query.where((row) => row.createdAt.lte(to));

  const [items, result] = await Promise.all([
    query
      .orderBy([(row) => row.createdAt.desc(), (row) => row.id.desc()])
      .limit(take)
      .offset(skip)
      .all(),
    query.aggregate((aggregate) => ({ total: aggregate.count() })),
  ]);

  return { items, total: result.total };
};

export const findAuditLogs = (
  tenantId: string,
  filters: Omit<AuditLogFilters, "from" | "to"> = {},
  client: AuditLogClient = db,
) =>
  client.orm.public.AuditLog.where({
    tenantId,
    ...(filters.storeId && { storeId: filters.storeId }),
    ...(filters.userId && { userId: filters.userId }),
    ...(filters.deviceId && { deviceId: filters.deviceId }),
    ...(filters.action && { action: filters.action }),
    ...(filters.entityType && { entityType: filters.entityType }),
    ...(filters.entityId && { entityId: filters.entityId }),
  }).all();
