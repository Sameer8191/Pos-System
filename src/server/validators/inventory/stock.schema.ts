import "server-only";
import { z } from "zod";
import { positiveQuantitySchema } from "../common/quantity.schema";

// Compatibility payload for /api/stock/adjustments. Persistence is handled by
// inventory.service, which stores signed NumericString(14,3) ledger entries.
export const stockAdjustmentSchema = z
  .strictObject({
    storeId: z.cuid2("Invalid store ID"),
    productId: z.cuid2("Invalid product ID"),
    quantity: positiveQuantitySchema,
    adjustmentType: z.enum(["IN", "OUT"]),
    reason: z.enum(["MANUAL_ADJUSTMENT", "DAMAGE", "EXPIRY", "PURCHASE_RETURN"]),
    note: z.string().trim().min(3, "Please explain the adjustment").max(250),
  })
  .superRefine((data, ctx) => {
    if (data.reason !== "MANUAL_ADJUSTMENT" && data.adjustmentType !== "OUT") {
      ctx.addIssue({
        code: "custom",
        path: ["adjustmentType"],
        message: "Damage, expiry and purchase returns must reduce stock",
      });
    }
  });

export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;
