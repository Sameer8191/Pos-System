import "server-only";
import { z } from "zod";

const unitBaseSchema = z.strictObject({
  name: z.string().trim().min(2, "Unit name must be at least 2 characters").max(50),

  code: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Unit code is required")
    .max(10, "Unit code cannot exceed 10 characters")
    .regex(/^[a-z0-9]+$/, "Unit code must contain only lowercase letters and numbers"),

  allowDecimal: z.boolean().optional(),
});

export const createUnitSchema = unitBaseSchema;

export const updateUnitSchema = unitBaseSchema
  .partial()
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    "At least one field must be provided",
  );

export type CreateUnitInput = z.infer<typeof createUnitSchema>;
export type UpdateUnitInput = z.infer<typeof updateUnitSchema>;