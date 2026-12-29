import "server-only";
import { z } from "zod";
import { paymentMethodSchema } from "./payment.schema";

export const saleStatusSchema = z.enum([
  "HELD",
  "COMPLETED",
  "CANCELLED",
  "VOID",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
]);

export const saleListQuerySchema = z.strictObject({
  storeId: z.cuid2("Invalid store ID"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().min(1).max(100).optional(),
  status: saleStatusSchema.optional(),
  paymentMethod: paymentMethodSchema.optional(),
  customerId: z.cuid2().optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
}).refine((query) => !query.from || !query.to || query.from <= query.to, {
  message: "Start date cannot be later than end date",
  path: ["from"],
});

export type SaleListQueryInput = z.infer<typeof saleListQuerySchema>;
