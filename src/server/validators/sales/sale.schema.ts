import "server-only";
import { z } from "zod";
import { positiveQuantitySchema } from "../common/quantity.schema";
import { paiseSchema } from "../common/money.schema";
import { paymentMethodSchema } from "./payment.schema";

export const saleItemSchema = z.strictObject({
  productId: z.cuid2("Invalid product ID"),
  quantity: positiveQuantitySchema,
});

const receiptChannelsSchema = z.array(z.enum(["EMAIL", "SMS", "WHATSAPP"]))
  .min(1).max(3)
  .refine((channels) => new Set(channels).size === channels.length, "Duplicate receipt channels are not allowed")
  .default(["EMAIL"]);

export type SaleItemInput = z.infer<typeof saleItemSchema>;

export const createSaleSchema = z.strictObject({
  clientId: z.string().trim().min(1, "Client ID is required").max(100),
  storeId: z.cuid2("Invalid store ID"),
  items: z
    .array(saleItemSchema)
    .min(1, "A sale must contain at least one item")
    .max(100, "A sale cannot contain more than 100 items")
    .refine((items) => new Set(items.map((item) => item.productId)).size === items.length, "A product can only appear once per sale"),

  customerId: z.cuid2("Invalid customer ID").optional(),

  receiptChannels: receiptChannelsSchema,

  discount: paiseSchema.default(0),

  paymentMethod: paymentMethodSchema,

  amountPaid: paiseSchema,

  tendered: paiseSchema.optional(),

  notes: z
    .string()
    .trim()
    .max(500, "Notes cannot exceed 500 characters")
    .optional(),
}).superRefine((data, ctx) => {
  if (data.paymentMethod === "CREDIT" && data.amountPaid !== 0) {
    ctx.addIssue({ code: "custom", path: ["amountPaid"], message: "Credit sales cannot include a payment" });
  }
  if (data.paymentMethod === "CASH") {
    if (data.tendered !== undefined && data.tendered < data.amountPaid) {
      ctx.addIssue({ code: "custom", path: ["tendered"], message: "Tendered amount cannot be less than amount paid" });
    }
  } else if (data.tendered !== undefined) {
    ctx.addIssue({ code: "custom", path: ["tendered"], message: "Tendered amount is only allowed for cash payments" });
  }
});

export type CreateSaleInput = z.infer<typeof createSaleSchema>;
