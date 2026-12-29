import "server-only";

import { z } from "zod";
import { paymentMethodSchema } from "../sales/payment.schema";

// --------------------------------------------------
// Shared field schemas
// --------------------------------------------------

const expenseCategorySchema = z
  .string()
  .trim()
  .min(1, "Expense category is required")
  .max(100, "Expense category cannot exceed 100 characters");

const expenseDescriptionSchema = z
  .string()
  .trim()
  .min(1, "Expense description is required")
  .max(500, "Expense description cannot exceed 500 characters");

const expenseAmountSchema = z
  .number()
  .int("Expense amount must be an integer in paise")
  .positive("Expense amount must be greater than zero");

const expenseReferenceSchema = z
  .string()
  .trim()
  .max(100, "Reference cannot exceed 100 characters")
  .nullable()
  .optional();

const expenseNotesSchema = z
  .string()
  .trim()
  .max(1000, "Notes cannot exceed 1000 characters")
  .nullable()
  .optional();

const expenseDateSchema = z.iso.datetime({ offset: true });

// --------------------------------------------------
// Create expense
// --------------------------------------------------

export const createExpenseSchema = z.strictObject({
  clientRef: z.string().trim().min(8, "Client reference is too short").max(100),
  category: expenseCategorySchema,
  description: expenseDescriptionSchema,
  amount: expenseAmountSchema,
  method: paymentMethodSchema.default("CASH"),
  reference: expenseReferenceSchema,
  spentAt: expenseDateSchema.optional(),
  notes: expenseNotesSchema,
});

// --------------------------------------------------
// Update expense
// --------------------------------------------------

export const updateExpenseSchema = createExpenseSchema
  .omit({ clientRef: true })
  .extend({ cashCorrection: z.enum(["RECONCILE", "RECORD_ONLY"]).default("RECONCILE") })
  .partial()
  .refine((data) => Object.keys(data).some((key) => key !== "cashCorrection"), {
    message: "At least one field must be provided for update",
  });

// --------------------------------------------------
// Expense ID params
// --------------------------------------------------

export const expenseIdSchema = z.strictObject({
  id: z.cuid2("Invalid expense ID"),
});

// --------------------------------------------------
// Expense query / filters
// --------------------------------------------------

export const expenseQuerySchema = z
  .strictObject({
    page: z.coerce
      .number()
      .int("Page must be an integer")
      .min(1, "Page must be at least 1")
      .default(1),

    limit: z.coerce
      .number()
      .int("Limit must be an integer")
      .min(1, "Limit must be at least 1")
      .max(50, "Limit cannot exceed 50")
      .default(10),

    category: expenseCategorySchema.optional(),

    method: paymentMethodSchema.optional(),

    search: z
      .string()
      .trim()
      .max(100, "Search cannot exceed 100 characters")
      .optional(),

    startDate: expenseDateSchema.optional(),

    endDate: expenseDateSchema.optional(),

    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .refine(
    (data) =>
      !data.startDate ||
      !data.endDate ||
      new Date(data.startDate) <= new Date(data.endDate),
    {
      message: "Start date cannot be later than end date",
      path: ["startDate"],
    }
  );

// --------------------------------------------------
// Inferred types
// --------------------------------------------------

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;

export type ExpenseIdInput = z.infer<typeof expenseIdSchema>;

export type ExpenseQueryInput = z.infer<typeof expenseQuerySchema>;
