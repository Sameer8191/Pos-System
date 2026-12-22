import "server-only";
import { z } from "zod";

const expenseCategoryNameSchema = z
  .string()
  .trim()
  .min(1, "Expense category name is required")
  .max(100, "Expense category name cannot exceed 100 characters");

export const createExpenseCategorySchema = z.strictObject({
  name: expenseCategoryNameSchema,
  isActive: z.boolean().optional(),
});

export const updateExpenseCategorySchema = z.strictObject({
  name: expenseCategoryNameSchema.optional(),
  isActive: z.boolean().optional(),
}).refine((data) => Object.values(data).some((value) => value !== undefined), {
  message: "At least one field must be provided for update",
});

export const expenseCategoryIdSchema = z.strictObject({
  categoryId: z.cuid2("Invalid expense category ID"),
});

export type CreateExpenseCategoryInput = z.infer<
  typeof createExpenseCategorySchema
>;

export type UpdateExpenseCategoryInput = z.infer<
  typeof updateExpenseCategorySchema
>;
