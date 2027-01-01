import "server-only";
import { z } from "zod";

const MAX_PASSWORD_BYTES = 72;

export const passwordBytesSchema = z
  .string()
  .refine(
    (password) => Buffer.byteLength(password, "utf8") <= MAX_PASSWORD_BYTES,
    "Password cannot exceed 72 bytes",
  );

export const registrationSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(50, "Name cannot exceed 50 characters"),

  email: z.email("Please enter a valid email address").trim().toLowerCase(),

  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .pipe(passwordBytesSchema),
});

export type RegistrationInput = z.infer<typeof registrationSchema>;

export const initialSetupSchema = registrationSchema.extend({
  tenantName: z.string().trim().min(2).max(50),
  tenantSlug: z.string().trim().toLowerCase().min(2).max(50)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Invalid tenant slug"),
  storeName: z.string().trim().min(2).max(100),
  storeCode: z.string().trim().toUpperCase().length(2)
    .regex(/^[A-Z0-9]{2}$/, "Store code must contain two letters or numbers"),
});
export type InitialSetupInput = z.infer<typeof initialSetupSchema>;

export const loginSchema = z.strictObject({
  email: z.email("Please enter a valid email address").trim().toLowerCase(),
  password: z
    .string()
    .min(1, "Password is required")
    .pipe(passwordBytesSchema),
  deviceId: z.string().min(8).max(200).optional(),
});

export type LoginInput = z.infer<typeof loginSchema>;

const cashierPin = z.string().regex(/^\d{6,12}$/, "PIN must be 6 to 12 digits");
export const pinLoginSchema = z.strictObject({
  userId: z.cuid2(),
  storeId: z.cuid2(),
  deviceId: z.string().min(8).max(200),
  pin: cashierPin,
});
export const pinSetupSchema = z.strictObject({
  storeId: z.cuid2(),
  password: z.string().min(1).max(72),
  pin: cashierPin,
});
export type PinLoginInput = z.infer<typeof pinLoginSchema>;
export type PinSetupInput = z.infer<typeof pinSetupSchema>;

export const forgotPasswordSchema = z.strictObject({
  email: z.email("Please enter a valid email address").trim().toLowerCase(),
});

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const resetPasswordSchema = z
  .object({
    token: z.string().min(1, "Reset token is required"),

    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .pipe(passwordBytesSchema),

    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),

    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .pipe(passwordBytesSchema),

    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  })
  .refine((data) => data.currentPassword !== data.newPassword, {
    message: "New password must be different from current password",
    path: ["newPassword"],
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
