import "server-only";
import { z } from "zod";
import { positivePaiseSchema } from "../common/money.schema";
import { collectedPaymentMethodSchema } from "./payment.schema";

const clientRefSchema = z
  .string()
  .trim()
  .min(8, "Client reference is too short")
  .max(100);

// Customer collections are entered as positive amounts; the ledger service
// records them as negative entries to reduce the receivable balance.
export const recordCustomerPaymentSchema = z.strictObject({
  clientRef: clientRefSchema,
  storeId: z.cuid2("Invalid store ID"),
  customerId: z.cuid2("Invalid customer ID"),
  amount: positivePaiseSchema,
  method: collectedPaymentMethodSchema,
  note: z
    .string()
    .trim()
    .max(500, "Note cannot exceed 500 characters")
    .nullable()
    .optional(),
});

export const customerLedgerQuerySchema = z
  .strictObject({
    storeId: z.cuid2("Invalid store ID").optional(),
    customerId: z.cuid2("Invalid customer ID").optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: "Start date cannot be later than end date",
    path: ["from"],
  });

export type RecordCustomerPaymentInput = z.infer<
  typeof recordCustomerPaymentSchema
>;
export type CustomerLedgerQueryInput = z.infer<
  typeof customerLedgerQuerySchema
>;
