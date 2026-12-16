import "server-only";

import AppError from "../../utils/error";

import {
  createAuditLog,
  findAuditLogPage,
  findAuditLogs,
  type CreateAuditLogInput,
  type AuditLogFilters,
} from "../../repositories/core/audit-log.repo";

import { paginationSchema } from "../../validators/common/pagination.schema";

// Create an immutable audit record.
export const createAuditLogService = async (
  data: CreateAuditLogInput,
) => {
  if (!data.tenantId) {
    throw new AppError("Tenant ID is required", 400);
  }

  if (!data.action.trim()) {
    throw new AppError("Audit action is required", 400);
  }

  if (!data.entityType.trim()) {
    throw new AppError("Entity type is required", 400);
  }

  return createAuditLog({
    ...data,
    action: data.action.trim(),
    entityType: data.entityType.trim(),
  });
};

// Get a paginated audit history for a tenant.
export const getAuditLogPageService = async (
  tenantId: string,
  filters: AuditLogFilters = {},
  pagination: { page: number; limit: number },
) => {
  if (!tenantId) {
    throw new AppError("Tenant ID is required", 400);
  }

  if (
    filters.from &&
    filters.to &&
    filters.from > filters.to
  ) {
    throw new AppError("Invalid audit log date range", 400);
  }

  const validatedPagination = paginationSchema.parse(pagination);

  const { page, limit } = validatedPagination;
  const skip = (page - 1) * limit;

  const { items, total } = await findAuditLogPage(
    tenantId,
    filters,
    { skip, take: limit },
  );

  return {
    items,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasNextPage: page * limit < total,
      hasPreviousPage: page > 1,
    },
  };
};

// Get audit records without date filtering or pagination.
export const getAuditLogsService = async (
  tenantId: string,
  filters: Omit<AuditLogFilters, "from" | "to"> = {},
) => {
  if (!tenantId) {
    throw new AppError("Tenant ID is required", 400);
  }

  return findAuditLogs(tenantId, filters);
};