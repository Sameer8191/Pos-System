import "server-only";

import { z } from "zod";

const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value;

const optionalStoreField = <T extends z.ZodType>(schema: T) =>
  z.preprocess(emptyToUndefined, schema.optional());

const nullableStoreField = <T extends z.ZodType>(schema: T) =>
  z.preprocess(emptyToUndefined, schema.nullable().optional());

const gstinValueSchema = z
  .string()
  .trim()
  .regex(
    /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/,
    "Invalid GSTIN format",
  );
const stateCodeValueSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{2}$/, "State code must contain exactly 2 digits");
const addressValueSchema = z
  .string()
  .trim()
  .min(2, "Address must be at least 2 characters")
  .max(200, "Address cannot exceed 200 characters");
const cityValueSchema = z
  .string()
  .trim()
  .min(2, "City must be at least 2 characters")
  .max(100, "City cannot exceed 100 characters");
const stateValueSchema = z
  .string()
  .trim()
  .min(2, "State must be at least 2 characters")
  .max(100, "State cannot exceed 100 characters");
const pincodeValueSchema = z
  .string()
  .trim()
  .regex(/^[0-9]{6}$/, "Pincode must contain exactly 6 digits");
const phoneValueSchema = z
  .string()
  .trim()
  .regex(/^[6-9][0-9]{9}$/, "Invalid Indian mobile number");

export const createStoreSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name cannot exceed 100 characters"),

  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2, "Code must be at least 2 characters")
    .max(2, "Code cannot exceed 2 characters")
    .regex(
      /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/,
      "Code must contain only uppercase letters, numbers, and hyphens",
    ),

  gstin: optionalStoreField(gstinValueSchema),
  stateCode: optionalStoreField(stateCodeValueSchema),
  addressLine1: optionalStoreField(addressValueSchema),
  addressLine2: optionalStoreField(addressValueSchema),
  city: optionalStoreField(cityValueSchema),
  state: optionalStoreField(stateValueSchema),
  pincode: optionalStoreField(pincodeValueSchema),
  phone: optionalStoreField(phoneValueSchema),
});

export type StoreInput = z.infer<typeof createStoreSchema>;

export const updateStoreSchema = createStoreSchema
  .omit({ code: true })
  .partial()
  .extend({
    gstin: nullableStoreField(gstinValueSchema),
    stateCode: nullableStoreField(stateCodeValueSchema),
    addressLine1: nullableStoreField(addressValueSchema),
    addressLine2: nullableStoreField(addressValueSchema),
    city: nullableStoreField(cityValueSchema),
    state: nullableStoreField(stateValueSchema),
    pincode: nullableStoreField(pincodeValueSchema),
    phone: nullableStoreField(phoneValueSchema),
  })
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "At least one field is required to update the store",
  });

export type UpdateStoreInput = z.infer<typeof updateStoreSchema>;
