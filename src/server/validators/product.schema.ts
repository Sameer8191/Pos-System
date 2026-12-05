import { z } from "zod";

const paise = z.number().int("Amount must be in whole paise");

// Defaults (isActive, taxInclusive, trackStock) come from Prisma, so they stay
// optional here. That also makes .partial() behave correctly for updates.
const productBaseSchema = z.strictObject({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),

  sku: z
    .string()
    .trim()
    .toUpperCase() // normalize before the regex runs
    .min(3, "SKU must be at least 3 characters")
    .max(30, "SKU cannot exceed 30 characters")
    .regex(/^[A-Z0-9-]+$/, "Only letters, numbers, and hyphens are allowed"),

  description: z.string().trim().max(500).optional(),
  imageUrl: z.url("Please enter a valid image URL").optional(),

  // HSN: 4, 6 or 8 digits
  hsnCode: z
    .string()
    .trim()
    .regex(/^\d{4}(\d{2}(\d{2})?)?$/, "HSN must be 4, 6 or 8 digits")
    .optional(),

  mrp: paise.positive("MRP must be greater than zero"),
  sellingPrice: paise.positive("Selling price must be greater than zero"),
  purchasePrice: paise
    .nonnegative("Purchase price cannot be negative")
    .optional(),

  taxInclusive: z.boolean().optional(),
  trackStock: z.boolean().optional(),
  isActive: z.boolean().optional(),

  categoryId: z.cuid2("Invalid category").optional(),
  unitId: z.cuid2("Unit is required"),
  taxRateId: z.cuid2("Tax rate is required"),
});

const sellingWithinMrp = (d: { mrp?: number; sellingPrice?: number }) =>
  d.mrp === undefined ||
  d.sellingPrice === undefined ||
  d.sellingPrice <= d.mrp;

const sellingWithinMrpIssue = {
  message: "Selling price cannot exceed MRP",
  path: ["sellingPrice"],
};

export const productBarcodeSchema = z.strictObject({
  code: z.string().trim().min(1).max(50),
  isPrimary: z.boolean().optional(),
});

export const addBarcodeSchema = z.strictObject(productBarcodeSchema.shape);

export const productListQuerySchema = z.strictObject({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
  search: z.string().trim().max(100).optional(),
});

export const createProductSchema = productBaseSchema
  .extend({
    barcodes: z
      .array(productBarcodeSchema)
      .max(10, "Too many barcodes")
      .refine(
        (list) => list.filter((b) => b.isPrimary).length <= 1,
        "Only one barcode can be primary",
      )
      .refine(
        (list) => new Set(list.map((b) => b.code)).size === list.length,
        "Duplicate barcodes",
      )
      .optional(),
  })
  .refine(sellingWithinMrp, sellingWithinMrpIssue);

export const updateProductSchema = productBaseSchema
  .partial()
  .extend({
    // nullable = lets the client clear the field
    description: productBaseSchema.shape.description.nullable(),
    imageUrl: productBaseSchema.shape.imageUrl.nullable(),
    hsnCode: productBaseSchema.shape.hsnCode.nullable(),
    purchasePrice: productBaseSchema.shape.purchasePrice.nullable(),
    categoryId: productBaseSchema.shape.categoryId.nullable(),
    // barcodes are managed through their own endpoints
  })
  .refine(
    (d) => Object.values(d).some((v) => v !== undefined),
    "At least one field must be provided",
  )
  .refine(sellingWithinMrp, sellingWithinMrpIssue);

export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
