import "server-only";
import AppError from "./error";

export type ImportRowError = { row: number; field: string; message: string };

// Carries every row-level problem so the client can show them all at once.
export class ImportValidationError extends AppError {
  constructor(public readonly errors: ImportRowError[]) {
    super(`Import failed: ${errors.length} problem(s) found`, 422);
  }
}