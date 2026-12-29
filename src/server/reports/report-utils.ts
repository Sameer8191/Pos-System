import "server-only";

import { findActiveStoreByIdForTenant } from "../repositories/core/store.repo";
import AppError from "../utils/error";

export type ReportFilters = {
  storeId?: string;
  from?: Date;
  to?: Date;
};

export const validateReportFilters = async (
  tenantId: string,
  filters: ReportFilters = {},
) => {
  if (!tenantId) throw new AppError("Tenant ID is required", 400);
  if (filters.from && Number.isNaN(filters.from.getTime())) {
    throw new AppError("Invalid report start date", 400);
  }
  if (filters.to && Number.isNaN(filters.to.getTime())) {
    throw new AppError("Invalid report end date", 400);
  }
  if (filters.from && filters.to && filters.from > filters.to) {
    throw new AppError("Report start date cannot be later than end date", 400);
  }
  if (filters.storeId && !(await findActiveStoreByIdForTenant(filters.storeId, tenantId))) {
    throw new AppError("Store not found", 404);
  }
  return filters;
};

export const reportDateInTimeZone = (date: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};

