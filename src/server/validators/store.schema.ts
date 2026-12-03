
import { z } from "zod";

const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

export const createStoreSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name cannot exceed 100 characters"),

  code: z
    .string()
    .trim()
    .min(2, "Code must be at least 2 characters")
    .max(20, "Code cannot exceed 20 characters")
    .regex(
      /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/,
      "Code must contain only uppercase letters, numbers, and hyphens",
    ),

  tenantId: z.string().trim().min(1, "Tenant ID is required"),

  gstin: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .regex(
        /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/,
        "Invalid GSTIN format",
      )
      .optional(),
  ),

  stateCode: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .regex(/^[0-9]{2}$/, "State code must contain exactly 2 digits")
      .optional(),
  ),

  addressLine1: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .min(2, "Address must be at least 2 characters")
      .max(200, "Address cannot exceed 200 characters")
      .optional(),
  ),

  addressLine2: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .min(2, "Address must be at least 2 characters")
      .max(200, "Address cannot exceed 200 characters")
      .optional(),
  ),

  city: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .min(2, "City must be at least 2 characters")
      .max(100, "City cannot exceed 100 characters")
      .optional(),
  ),

  state: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .min(2, "State must be at least 2 characters")
      .max(100, "State cannot exceed 100 characters")
      .optional(),
  ),

  pincode: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .regex(/^[0-9]{6}$/, "Pincode must contain exactly 6 digits")
      .optional(),
  ),

  phone: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .regex(/^[6-9][0-9]{9}$/, "Invalid Indian mobile number")
      .optional(),
  ),
});

export type StoreInput = z.infer<typeof createStoreSchema>;

export const updateStoreSchema = createStoreSchema
  .omit({
    code: true,
    tenantId: true,
  })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one field is required to update the store",
  });

export type UpdateStoreInput = z.infer<typeof updateStoreSchema>;