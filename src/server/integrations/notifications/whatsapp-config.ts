import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { db } from "@/src/server/prisma/db";

const KEY = "whatsapp.receipts";
const encryptionKey = () => {
  const encoded = process.env.WHATSAPP_CONFIG_ENCRYPTION_KEY;
  if (!encoded) throw new Error("WHATSAPP_CONFIG_ENCRYPTION_KEY is not configured");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("WHATSAPP_CONFIG_ENCRYPTION_KEY must be base64 for 32 bytes");
  return key;
};
export const encryptWhatsAppToken = (token: string) => {
  const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const content = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${content.toString("base64url")}`;
};
const decrypt = (value: string) => {
  const [ivText, tagText, contentText] = value.split(".");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivText, "base64url"));
  decipher.setAuthTag(Buffer.from(tagText, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(contentText, "base64url")), decipher.final()]).toString("utf8");
};
type Config = { accessToken: string; phoneNumberId: string; templateName: string; templateLanguage: string; apiVersion: string };
export const getTenantWhatsAppConfig = async (tenantId: string): Promise<Config> => {
  const setting = await db.orm.public.TenantSetting.where({ tenantId, key: KEY }).first();
  if (!setting) return {
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN?.trim() ?? "", phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() ?? "",
    templateName: process.env.WHATSAPP_RECEIPT_TEMPLATE_NAME?.trim() ?? "", templateLanguage: process.env.WHATSAPP_RECEIPT_TEMPLATE_LANGUAGE?.trim() || "en", apiVersion: process.env.WHATSAPP_API_VERSION?.trim() || "v27.0",
  };
  const value = setting.value as { accessTokenEncrypted: string; phoneNumberId: string; templateName: string; templateLanguage: string; apiVersion: string };
  return { accessToken: decrypt(value.accessTokenEncrypted), phoneNumberId: value.phoneNumberId, templateName: value.templateName, templateLanguage: value.templateLanguage, apiVersion: value.apiVersion };
};

export const saveTenantWhatsAppConfig = async (tenantId: string, config: Config) => {
  const data = { accessTokenEncrypted: encryptWhatsAppToken(config.accessToken), phoneNumberId: config.phoneNumberId, templateName: config.templateName, templateLanguage: config.templateLanguage, apiVersion: config.apiVersion };
  const current = await db.orm.public.TenantSetting.where({ tenantId, key: KEY }).first();
  if (current) return db.orm.public.TenantSetting.whereUnique({ id: current.id, tenantId }).update({ value: data });
  return db.orm.public.TenantSetting.create({ tenantId, key: KEY, value: data });
};

export const tenantWhatsAppConfigStatus = async (tenantId: string) => {
  const setting = await db.orm.public.TenantSetting.where({ tenantId, key: KEY }).first();
  return { configured: Boolean(setting) || Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_RECEIPT_TEMPLATE_NAME), source: setting ? "tenant" : "environment" };
};
