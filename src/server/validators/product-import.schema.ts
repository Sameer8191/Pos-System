import { z } from "zod";

import { createProductSchema } from "./product.schema";

// Maximum products allowed in one import request.
const MAX_IMPORT_PRODUCTS = 500;

export const productImportSchema = z.strictObject({
  products: z
    .array(createProductSchema)
    .min(1, "At least one product is required")
    .max(
      MAX_IMPORT_PRODUCTS,
      `You can import a maximum of ${MAX_IMPORT_PRODUCTS} products at once`,
    )
    .superRefine((items, ctx) => {
      const seen = new Map<string, number>();
      items.forEach((item, index) => {
        const key = item.sku; // adjust to your unique field
        if (!key) return;
        const first = seen.get(key);
        if (first !== undefined) {
          ctx.addIssue({
            code: "custom",
            path: [index, "sku"],
            message: `Duplicate SKU (also in row ${first + 1})`,
          });
        } else {
          seen.set(key, index);
        }
      });
    }),
});

export type ProductImportInput = z.infer<typeof productImportSchema>;