import "server-only";
import { z } from "zod";

const taxRateBaseSchema = z.strictObject({
  name: z.string().trim().min(2, "Tax rate name must be at least 2 characters").max(50),

  rateBps: z
    .number()
    .int("Tax rate must be a whole number")
    .min(0, "Tax rate cannot be negative")
    .max(10000, "Tax rate cannot exceed 100%"),

  isActive: z.boolean().optional(),
});

export const createTaxRateSchema = taxRateBaseSchema;

export const updateTaxRateSchema = taxRateBaseSchema
  .partial()
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    "At least one field must be provided",
  );

export type CreateTaxRateInput = z.infer<typeof createTaxRateSchema>;
export type UpdateTaxRateInput = z.infer<typeof updateTaxRateSchema>;