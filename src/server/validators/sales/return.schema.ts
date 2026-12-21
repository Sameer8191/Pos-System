import "server-only";
import { z } from "zod";
import { positiveQuantitySchema } from "../common/quantity.schema";

export const createReturnSchema = z.strictObject({
  saleId: z.cuid2("Invalid sale ID"),
  clientId: z.string().trim().min(1).max(100),
  reason: z.string().trim().min(1).max(500),
  items: z
    .array(
      z.strictObject({
        saleLineId: z.cuid2("Invalid sale line ID"),
        quantity: positiveQuantitySchema,
      }),
    )
    .min(1)
    .max(100)
    .refine(
      (items) => new Set(items.map((item) => item.saleLineId)).size === items.length,
      "A sale line can only appear once per return",
    ),
});

export const returnIdSchema = z.strictObject({
  id: z.cuid2("Invalid return ID"),
});

export type CreateReturnInput = z.infer<typeof createReturnSchema>;
export type ReturnIdInput = z.infer<typeof returnIdSchema>;
