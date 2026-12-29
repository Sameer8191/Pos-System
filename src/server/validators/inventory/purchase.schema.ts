import "server-only";
import { z } from "zod";
import { paiseSchema } from "../common/money.schema";
import { positiveQuantitySchema } from "../common/quantity.schema";

const optionalLabel = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} cannot exceed ${max} characters`)
    .nullable()
    .optional();

const purchaseItemSchema = z.strictObject({
  productId: z.cuid2("Invalid product ID"),
  quantity: positiveQuantitySchema,
  unitCost: paiseSchema,
  taxRateBps: z.number().int().min(0).max(10_000).optional(),
  taxAmount: paiseSchema.optional(),
  discountAmount: paiseSchema.optional(),
});

export const createPurchaseSchema = z.strictObject({
  clientId: z.string().trim().min(8).max(100),
  storeId: z.cuid2("Invalid store ID"),
  supplierId: z.cuid2("Invalid supplier ID").nullable().optional(),
  reference: optionalLabel(100, "Reference"),
  notes: optionalLabel(1000, "Notes"),
  items: z
    .array(purchaseItemSchema)
    .min(1, "A purchase must contain at least one item")
    .max(200)
    .refine(
      (items) =>
        new Set(items.map((item) => item.productId)).size === items.length,
      "A product can only appear once per purchase",
    ),
  discount: paiseSchema.optional(),
});

export const updatePurchaseSchema = z
  .strictObject({
    supplierId: z.cuid2("Invalid supplier ID").nullable().optional(),
    reference: optionalLabel(100, "Reference"),
    notes: optionalLabel(1000, "Notes"),
    items: z
      .array(purchaseItemSchema)
      .min(1)
      .max(200)
      .refine(
        (items) =>
          new Set(items.map((item) => item.productId)).size === items.length,
        "A product can only appear once per purchase",
      )
      .optional(),
    discount: paiseSchema.optional(),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "At least one field must be provided for update",
  });

export const purchaseIdSchema = z.strictObject({
  id: z.cuid2("Invalid purchase ID"),
});

const purchaseWorkflowLine = z.strictObject({
  purchaseLineId: z.cuid2("Invalid purchase line ID"),
  quantity: positiveQuantitySchema,
});
const purchaseWorkflowClientId = z.string().trim().min(8).max(100);
const purchaseWorkflowItems = z.array(purchaseWorkflowLine).min(1).max(200)
  .refine((items) => new Set(items.map((item) => item.purchaseLineId)).size === items.length,
    "A purchase line can only appear once");

export const receivePurchaseSchema = z.strictObject({
  clientId: purchaseWorkflowClientId,
  storeId: z.cuid2(),
  reference: optionalLabel(100, "Reference"),
  notes: optionalLabel(1000, "Notes"),
  items: purchaseWorkflowItems,
});

export const returnPurchaseSchema = z.strictObject({
  clientId: purchaseWorkflowClientId,
  storeId: z.cuid2(),
  reference: optionalLabel(100, "Reference"),
  reason: z.string().trim().min(3).max(500),
  items: purchaseWorkflowItems,
});

export const supplierPaymentSchema = z.strictObject({
  storeId: z.cuid2(),
  clientId: purchaseWorkflowClientId,
  amount: paiseSchema.refine((amount) => amount > 0, "Payment amount must be greater than zero"),
  method: z.enum(["CASH", "CARD", "UPI", "WALLET", "OTHER"]),
  reference: optionalLabel(100, "Reference"),
});

export const purchaseQuerySchema = z
  .strictObject({
    storeId: z.cuid2("Invalid store ID").optional(),
    supplierId: z.cuid2("Invalid supplier ID").optional(),
    status: z
      .enum(["DRAFT", "PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED"])
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .refine((data) => !data.from || !data.to || data.from <= data.to, {
    message: "Start date cannot be later than end date",
    path: ["from"],
  });

export type PurchaseItemInput = z.infer<typeof purchaseItemSchema>;
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;
export type UpdatePurchaseInput = z.infer<typeof updatePurchaseSchema>;
export type PurchaseIdInput = z.infer<typeof purchaseIdSchema>;
export type ReceivePurchaseInput = z.infer<typeof receivePurchaseSchema>;
export type ReturnPurchaseInput = z.infer<typeof returnPurchaseSchema>;
export type SupplierPaymentInput = z.infer<typeof supplierPaymentSchema>;
export type PurchaseQueryInput = z.infer<typeof purchaseQuerySchema>;
