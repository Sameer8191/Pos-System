import "server-only";
import { z } from "zod";

const MAX_VALUE_BYTES = 10_000;

const settingKeySchema = z
  .string()
  .trim()
  .min(1, "Setting key is required")
  .max(100, "Setting key cannot exceed 100 characters")
  .regex(
    /^[a-zA-Z][a-zA-Z0-9_-]*$/,
    "Setting key must start with a letter and contain only letters, numbers, underscores, and hyphens",
  );

const jsonSchema = z.json();

// Prisma's required Json column should not receive a plain null
const settingValueSchema = jsonSchema
  .refine(
    (v): v is NonNullable<z.infer<typeof jsonSchema>> => v !== null,
    "Setting value cannot be null",
  )
  .refine(
    (v) => new TextEncoder().encode(JSON.stringify(v)).length <= MAX_VALUE_BYTES,
    "Setting value is too large",
  );

const createSettingSchema = z.strictObject({
  key: settingKeySchema,
  value: settingValueSchema,
});

const updateSettingSchema = z.strictObject({
  value: settingValueSchema,
});

// Body schemas (tenantId comes from the session, never from the client)
export const createTenantSettingSchema = createSettingSchema;
export const createStoreSettingSchema = createSettingSchema;
export const updateTenantSettingSchema = updateSettingSchema;
export const updateStoreSettingSchema = updateSettingSchema;

// Route param schemas
export const tenantSettingParamsSchema = z.strictObject({
  key: settingKeySchema,
});

export const storeSettingsParamsSchema = z.strictObject({
  storeId: z.cuid2("Invalid store id"),
});

export const storeSettingParamsSchema = storeSettingsParamsSchema.extend({
  key: settingKeySchema,
});

export type CreateTenantSettingInput = z.infer<typeof createTenantSettingSchema>;
export type CreateStoreSettingInput = z.infer<typeof createStoreSettingSchema>;
export type UpdateTenantSettingInput = z.infer<typeof updateTenantSettingSchema>;
export type UpdateStoreSettingInput = z.infer<typeof updateStoreSettingSchema>;
export type TenantSettingParams = z.infer<typeof tenantSettingParamsSchema>;
export type StoreSettingsParams = z.infer<typeof storeSettingsParamsSchema>;
export type StoreSettingParams = z.infer<typeof storeSettingParamsSchema>;