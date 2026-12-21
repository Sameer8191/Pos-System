import "server-only";
import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import AppError from "../utils/error";
import { ImportValidationError } from "../utils/import-error";
import { logger } from "../utils/logger";
import { mapPrismaError } from "../utils/prisma-error";

const errorHandler = (error: unknown): NextResponse => {
  unstable_rethrow(error);
  const mappedError = mapPrismaError(error);

  // Must come before the generic AppError check, or `errors` is never sent.
  if (error instanceof ImportValidationError) {
    return NextResponse.json(
      {
        success: false,
        message: error.message,
        status: error.status,
        errors: error.errors,
      },
      {
        status: error.statusCode,
      },
    );
  }

  if (mappedError instanceof AppError && mappedError.isOperational) {
    return NextResponse.json(
      {
        success: false,
        message: mappedError.message,
        status: mappedError.status,
      },
      {
        status: mappedError.statusCode,
      },
    );
  }

  // Unknown or non-operational errors: log the details, return nothing internal.
  logger.error({ err: mappedError }, "Unhandled API error");
  return NextResponse.json(
    {
      success: false,
      message: "Internal Server Error",
    },
    {
      status: 500,
    },
  );
};

export { errorHandler };
