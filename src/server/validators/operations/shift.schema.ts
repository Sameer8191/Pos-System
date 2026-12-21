import "server-only";
import { z } from "zod";
import { paiseSchema } from "../common/money.schema";

const notesSchema = z.string().trim().max(1000, "Notes cannot exceed 1000 characters").nullable().optional();

export const openShiftSchema = z.strictObject({
  storeId: z.cuid2("Invalid store ID"),
  openingCash: paiseSchema,
  notes: notesSchema,
});

export const closeShiftSchema = z.strictObject({
  closingCash: paiseSchema,
  notes: notesSchema,
});

export const shiftIdSchema = z.strictObject({ id: z.cuid2("Invalid shift ID") });

export const shiftQuerySchema = z.strictObject({
  storeId: z.cuid2("Invalid store ID").optional(),
  status: z.enum(["OPEN", "CLOSED"]).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).refine((data) => !data.from || !data.to || data.from <= data.to, {
  message: "Start date cannot be later than end date",
  path: ["from"],
});

export type OpenShiftInput = z.infer<typeof openShiftSchema>;
export type CloseShiftInput = z.infer<typeof closeShiftSchema>;
export type ShiftIdInput = z.infer<typeof shiftIdSchema>;
export type ShiftQueryInput = z.infer<typeof shiftQuerySchema>;
