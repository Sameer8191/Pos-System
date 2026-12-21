import "server-only";
import { z } from "zod";

const expenseCategoryNameSchema = z
  .string()
  .trim()
  .min(1, "Expense category name is required")
  .max(100, "Expense category name cannot exceed 100 characters");

const expenseCategoryDescriptionSchema = z
  .string()
  .trim()
  .max(500, "Description cannot exceed 500 characters")
  .nullable()
  .optional();

export const createExpenseCategorySchema = z.strictObject({
  name: expenseCategoryNameSchema,
  description: expenseCategoryDescriptionSchema,
});

export const updateExpenseCategorySchema = z.strictObject({
  name: expenseCategoryNameSchema.optional(),
  description: expenseCategoryDescriptionSchema,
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
