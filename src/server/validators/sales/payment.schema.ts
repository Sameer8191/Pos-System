import "server-only";
import { z } from "zod";
import { positivePaiseSchema } from "../common/money.schema";

// Match your Prisma PaymentMode enum.
export const paymentMethodSchema = z.enum([
  "CASH",
  "CARD",
  "UPI",
  "CREDIT",
  "WALLET",
  "OTHER",
]);

// Credit is an account balance, not a tender that can be collected as a payment.
export const collectedPaymentMethodSchema = paymentMethodSchema.exclude(["CREDIT"]);

// Create payment
export const createPaymentSchema = z
  .strictObject({
    clientId: z.string().trim().min(1, "Client ID is required").max(100),

    storeId: z.cuid2("Invalid store ID"),

    saleId: z.cuid2("Invalid sale ID"),

    method: collectedPaymentMethodSchema,

    amount: positivePaiseSchema,

    tendered: positivePaiseSchema.optional(),

    reference: z
      .string()
      .trim()
      .max(100, "Reference cannot exceed 100 characters")
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.method === "CASH") {
      if (data.tendered === undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["tendered"],
          message: "Tendered amount is required for cash payments",
        });
      } else if (data.tendered < data.amount) {
        ctx.addIssue({
          code: "custom",
          path: ["tendered"],
          message: "Tendered amount cannot be less than payment amount",
        });
      }
    } else if (data.tendered !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["tendered"],
        message: "Tendered amount is only allowed for cash payments",
      });
    }
  });

// Payment ID params
export const paymentIdSchema = z.strictObject({
  id: z.cuid2("Invalid payment ID"),
});

// Inferred types
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

export type PaymentIdInput = z.infer<typeof paymentIdSchema>;
