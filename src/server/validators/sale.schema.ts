import { z } from "zod";

export const saleItemSchema = z.strictObject({
  productId: z.cuid2("Invalid product ID"),

  quantity: z
    .number()
    .int("Quantity must be a whole number")
    .positive("Quantity must be greater than zero"),
});

export type SaleItemInput = z.infer<typeof saleItemSchema>;

export const createSaleSchema = z.strictObject({
  storeId: z.cuid2("Invalid store ID"),
  items: z
    .array(saleItemSchema)
    .min(1, "A sale must contain at least one item")
    .max(100, "A sale cannot contain more than 100 items")
    .refine((items) => new Set(items.map((item) => item.productId)).size === items.length, "A product can only appear once per sale"),

  customerId: z.cuid2("Invalid customer ID").optional(),

  discount: z
    .number()
    .int("Discount must be integer paise")
    .nonnegative("Discount cannot be negative")
    .default(0),

  paymentMethod: z.enum(
    ["CASH", "CARD", "UPI", "CREDIT", "WALLET", "OTHER"],
    "Please select a valid payment method",
  ),

  amountPaid: z
    .number()
    .int("Amount paid must be integer paise")
    .nonnegative("Amount paid cannot be negative"),

  notes: z
    .string()
    .trim()
    .max(500, "Notes cannot exceed 500 characters")
    .optional(),
});

export type CreateSaleInput = z.infer<typeof createSaleSchema>;
