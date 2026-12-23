import "server-only";
import AppError from "./error";

// Turns database constraint errors into clean AppErrors.
// Prisma 8 throws SqlQueryError with the Postgres SQLSTATE and constraint name.
export const mapPrismaError = (error: unknown): unknown => {
  if (error instanceof AppError) return error;

  const e = error as {
    sqlState?: unknown;
    constraint?: unknown;
    cause?: { sqlState?: unknown; code?: unknown; constraint?: unknown };
  } | null;
  const state = e?.sqlState ?? e?.cause?.sqlState ?? e?.cause?.code;
  const constraint = String(e?.constraint ?? e?.cause?.constraint ?? "").toLowerCase();

  if (state === "23505") {
    if (constraint.toLowerCase().includes("supplier") && constraint.toLowerCase().includes("name")) {
      return new AppError("Supplier name already exists", 409);
    }
    if (constraint.includes("sku")) {
      return new AppError("Product SKU already exists", 409);
    }
    if (constraint.includes("code")) {
      return new AppError("Code already exists", 409);
    }
    return new AppError("Duplicate value", 409);
  }
  if (state === "23503") {
    return new AppError(
      "Referenced record not found or belongs to another tenant",
      400,
    );
  }
  if (state === "40001" || state === "40P01") {
    return new AppError("Operation conflicted, please retry", 409);
  }
  return error;
};

export const withDbErrors = async <T>(fn: () => Promise<T>): Promise<T> => {
  try {
    return await fn();
  } catch (error) {
    throw mapPrismaError(error);
  }
};
