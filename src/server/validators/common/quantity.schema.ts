import "server-only";
import { z } from "zod";
import { toMilli } from "../../utils/decimal";

// Prisma NumericString(14,3): validate decimal text and normalize JSON numbers
// to strings so services can do exact milli-unit arithmetic.
const normalizeQuantity = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? String(value) : value;

const quantityStringSchema = z.preprocess(
  normalizeQuantity,
  z
    .string()
    .trim()
    .regex(/^\d{1,11}(?:\.\d{1,3})?$/, "Quantity must have at most 3 decimal places"),
);

export const positiveQuantitySchema = quantityStringSchema.refine(
  (value) => toMilli(value) > 0n,
  "Quantity must be greater than zero",
);

export const nonNegativeQuantitySchema = quantityStringSchema;

export const signedQuantitySchema = z.preprocess(
  normalizeQuantity,
  z
    .string()
    .trim()
    .regex(/^-?\d{1,11}(?:\.\d{1,3})?$/, "Quantity must have at most 3 decimal places")
    .refine((value) => toMilli(value) !== 0n, "Quantity cannot be zero"),
);
