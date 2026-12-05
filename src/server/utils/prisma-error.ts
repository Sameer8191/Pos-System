import AppError from "./error";

// Turns Prisma constraint errors into clean AppErrors.
export const mapPrismaError = (error: unknown): unknown => {
  if (error instanceof AppError) return error;

  const e = error as { code?: string; meta?: { target?: string | string[] } };

  if (e?.code === "P2002") {
    const target = [e.meta?.target ?? []].flat().join(",").toLowerCase();
    if (target.includes("sku")) {
      return new AppError("Product SKU already exists", 409);
    }
    if (target.includes("code")) {
      return new AppError("Barcode already exists", 409);
    }
    return new AppError("Duplicate value", 409);
  }

  if (e?.code === "P2003") {
    return new AppError(
      "Referenced record not found or belongs to another tenant",
      400,
    );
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