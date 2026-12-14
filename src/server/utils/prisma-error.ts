import AppError from "./error";

// Turns Prisma constraint errors into clean AppErrors.
export const mapPrismaError = (error: unknown): unknown => {
  if (error instanceof AppError) return error;

  const e = error as {
    code?: unknown;
    meta?: { target?: string | string[] };
    cause?: {
      code?: unknown;
      meta?: { target?: string | string[] };
    };
  } | null;
  const code = typeof e?.code === "string"
    ? e.code
    : typeof e?.cause?.code === "string"
      ? e.cause.code
      : undefined;
  const meta = e?.meta ?? e?.cause?.meta;

  if (code === "P2002") {
    const target = [meta?.target ?? []].flat().join(",").toLowerCase();
    if (target.includes("sku")) {
      return new AppError("Product SKU already exists", 409);
    }
    if (target.includes("code")) {
      return new AppError("Code already exists", 409);
    }
    return new AppError("Duplicate value", 409);
  }

  if (code === "P2003") {
    return new AppError(
      "Referenced record not found or belongs to another tenant",
      400,
    );
  }

  if (code === "P2034") {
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