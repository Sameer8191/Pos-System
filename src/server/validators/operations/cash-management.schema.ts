import "server-only";
import { z } from "zod";
import { positivePaiseSchema } from "../common/money.schema";
import { paymentMethodSchema } from "../sales/payment.schema";

export const cashMovementSchema = z.strictObject({
  storeId: z.cuid2("Invalid store ID"),
  clientRef: z.string().trim().min(8, "Client reference is too short").max(100),
  direction: z.enum(["IN", "OUT"]),
  amount: positivePaiseSchema,
  method: paymentMethodSchema.default("CASH"),
  note: z
    .string()
    .trim()
    .max(500, "Note cannot exceed 500 characters")
    .nullable()
    .optional(),
});

export const cashTransactionIdSchema = z.strictObject({
  id: z.cuid2("Invalid cash transaction ID"),
});

export const cashTransactionQuerySchema = z
  .strictObject({
    storeId: z.cuid2("Invalid store ID").optional(),
    method: paymentMethodSchema.optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: "Start date cannot be later than end date",
    path: ["from"],
  });

export type CashMovementInput = z.infer<typeof cashMovementSchema>;
export type CashTransactionIdInput = z.infer<typeof cashTransactionIdSchema>;
export type CashTransactionQueryInput = z.infer<
  typeof cashTransactionQuerySchema
>;
