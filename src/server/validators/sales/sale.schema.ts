import "server-only";
import { z } from "zod";
import { positiveQuantitySchema } from "../common/quantity.schema";
import { paiseSchema } from "../common/money.schema";
import { collectedPaymentMethodSchema, paymentMethodSchema } from "./payment.schema";

const salePaymentSchema = z.strictObject({
  method: collectedPaymentMethodSchema,
  amount: paiseSchema.refine((amount) => amount > 0, "Payment amount must be greater than zero"),
  tendered: paiseSchema.optional(),
  reference: z.string().trim().max(100).optional(),
}).superRefine((payment, ctx) => {
  if (payment.method === "CASH") {
    if (payment.tendered === undefined) {
      ctx.addIssue({ code: "custom", path: ["tendered"], message: "Tendered amount is required for cash payments" });
    } else if (payment.tendered < payment.amount) {
      ctx.addIssue({ code: "custom", path: ["tendered"], message: "Tendered amount cannot be less than payment amount" });
    }
  } else if (payment.tendered !== undefined) {
    ctx.addIssue({ code: "custom", path: ["tendered"], message: "Tendered amount is only allowed for cash payments" });
  }
});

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
  terminalId: z.cuid2("Invalid terminal ID").optional(),
  placeOfSupplyStateCode: z.string().regex(/^\d{2}$/, "Place of supply must be a two-digit GST state code").optional(),
  offlineSnapshot: z.strictObject({
    saleAt: z.number().int().nonnegative().refine(
      (saleAt) => saleAt >= Date.now() - 72 * 60 * 60 * 1000 && saleAt <= Date.now() + 5 * 60 * 1000,
      "Offline sale time must be within the last 72 hours and no more than 5 minutes in the future",
    ),
    items: z.array(z.strictObject({
      productId: z.cuid2(),
      unitPrice: paiseSchema,
      taxRateBps: z.number().int().min(0).max(10000),
      taxInclusive: z.boolean(),
      priceProof: z.string().regex(/^[a-f0-9]{64}$/i),
    })).min(1).max(100).refine((items) => new Set(items.map((item) => item.productId)).size === items.length, "Duplicate price snapshot product"),
  }).optional(),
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

  payments: z.array(salePaymentSchema).min(1).max(6).optional(),

  tendered: paiseSchema.optional(),

  notes: z
    .string()
    .trim()
    .max(500, "Notes cannot exceed 500 characters")
    .optional(),
}).superRefine((data, ctx) => {
  if (data.payments) {
    const paymentsTotal = data.payments.reduce((sum, payment) => sum + payment.amount, 0);
    if (paymentsTotal !== data.amountPaid) {
      ctx.addIssue({ code: "custom", path: ["payments"], message: "Payment amounts must add up to amount paid" });
    }
    if (data.paymentMethod === "CREDIT") {
      ctx.addIssue({ code: "custom", path: ["payments"], message: "Credit balance cannot be included in tender payments" });
    }
    if (data.tendered !== undefined) {
      ctx.addIssue({ code: "custom", path: ["tendered"], message: "Use tendered on each cash payment when providing payments" });
    }
  }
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
