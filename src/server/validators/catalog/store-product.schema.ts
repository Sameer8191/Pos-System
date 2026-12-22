import "server-only";
import { z } from "zod";
import { positivePaiseSchema } from "../common/money.schema";

export const storeProductOverrideSchema = z.strictObject({
  sellingPriceOverride: positivePaiseSchema.nullable().optional(),
  isAvailable: z.boolean().optional(),
}).refine((data) => Object.values(data).some((value) => value !== undefined), {
  message: "At least one override must be provided",
});

export type StoreProductOverrideInput = z.infer<typeof storeProductOverrideSchema>;
