import { NextResponse } from "next/server";
import AppError from "../utils/error";
import { ImportValidationError } from "../utils/import-error";
import { logger } from "../utils/logger";

const errorHandler = (error: unknown): NextResponse => {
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

  if (error instanceof AppError && error.isOperational) {
    return NextResponse.json(
      {
        success: false,
        message: error.message,
        status: error.status,
      },
      {
        status: error.statusCode,
      },
    );
  }

  // Unknown or non-operational errors: log the details, return nothing internal.
  logger.error({ err: error }, "Unhandled API error");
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
