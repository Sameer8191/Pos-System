import "server-only";
import { z } from "zod";
import { paiseSchema } from "../common/money.schema";

export const createCustomerSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(100, "Name cannot exceed 100 characters"),

  email: z.email("Please enter a valid email address").trim().toLowerCase().optional(),

  phone: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, "Please enter a valid 10-digit mobile number")
    .optional(),

  address: z
    .string()
    .trim()
    .max(250, "Address cannot exceed 250 characters")
    .optional(),
  creditLimit: paiseSchema.default(0),
  whatsappReceiptOptIn: z.boolean().default(false),
}).refine((customer) => customer.email || customer.phone, {
  message: "Provide an email or phone number",
  path: ["phone"],
});

export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = z.strictObject({
  name: createCustomerSchema.shape.name.optional(),
  email: createCustomerSchema.shape.email.nullable().optional(),
  phone: createCustomerSchema.shape.phone.nullable().optional(),
  address: createCustomerSchema.shape.address.nullable().optional(),
  creditLimit: paiseSchema.optional(),
  whatsappReceiptOptIn: z.boolean().optional(),
}).refine((data) => Object.keys(data).length > 0, "At least one customer field is required");

export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
