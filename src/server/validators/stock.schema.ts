import { z } from "zod";

export const stockAdjustmentSchema = z.strictObject({
  storeId: z.cuid2("Invalid store ID"),
  productId: z.cuid2("Invalid product ID"),

  quantity: z
    .number()
    .int("Quantity must be a whole number")
    .positive("Quantity must be greater than zero"),

  adjustmentType: z.enum(["IN", "OUT"]),

  reason: z.enum(["PURCHASE", "PURCHASE_RETURN", "SALE_RETURN", "MANUAL_ADJUSTMENT", "STOCK_COUNT_ADJUSTMENT", "DAMAGE", "EXPIRY", "OPENING_STOCK"]),

  note: z
    .string()
    .trim()
    .max(500, "Note cannot exceed 500 characters")
    .optional(),
});

export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;
