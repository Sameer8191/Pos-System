import "server-only";
import { z } from "zod";

// Prisma Int is signed 32-bit; currency amounts are integer paise.
export const paiseSchema = z
  .number()
  .int("Amount must be in whole paise")
  .min(0, "Amount cannot be negative")
  .max(2_147_483_647, "Amount exceeds the maximum supported value");

export const positivePaiseSchema = paiseSchema.min(1, "Amount must be greater than zero");
