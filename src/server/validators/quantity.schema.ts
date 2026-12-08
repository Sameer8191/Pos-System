import { z } from "zod";

const normalizeQuantity = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? String(value) : value;

export const positiveQuantitySchema = z.preprocess(
  normalizeQuantity,
  z
    .string()
    .trim()
    .regex(/^\d{1,11}(?:\.\d{1,3})?$/, "Quantity must have at most 3 decimal places")
    .refine((value) => {
      const [whole, fraction = ""] = value.split(".");
      return BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, "0")) > 0n;
    }, "Quantity must be greater than zero"),
);
