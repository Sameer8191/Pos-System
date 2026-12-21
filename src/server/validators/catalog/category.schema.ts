import "server-only";
import { z } from "zod";

export const createCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Category name must be at least 2 characters")
      .max(50, "Category name cannot exceed 50 characters"),
  })
  .strict();

export const updateCategorySchema = createCategorySchema
  .partial()
  .refine(
    (data) => Object.values(data).some((v) => v !== undefined),
    "At least one field is required to update a category",
  );

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
