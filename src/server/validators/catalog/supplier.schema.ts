import "server-only";
import { z } from "zod";

const optionalText = (max: number, label: string) =>
  z.string().trim().max(max, `${label} cannot exceed ${max} characters`).nullable().optional();

const supplierBaseSchema = z.strictObject({
  name: z.string().trim().min(1, "Supplier name is required").max(100),
  phone: optionalText(20, "Phone number"),
  email: z.email("Invalid email address").trim().toLowerCase().max(254).nullable().optional(),
  address: optionalText(500, "Address"),
  notes: optionalText(1000, "Notes"),
  isActive: z.boolean().optional(),
});

export const createSupplierSchema = supplierBaseSchema;

export const updateSupplierSchema = supplierBaseSchema
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "At least one field must be provided for update",
  });

export const supplierIdSchema = z.strictObject({ id: z.cuid2("Invalid supplier ID") });

export const supplierQuerySchema = z.strictObject({
  search: z.string().trim().max(100).optional(),
  isActive: z.stringbool().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type CreateSupplierInput = z.infer<typeof createSupplierSchema>;
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
export type SupplierIdInput = z.infer<typeof supplierIdSchema>;
export type SupplierQueryInput = z.infer<typeof supplierQuerySchema>;
