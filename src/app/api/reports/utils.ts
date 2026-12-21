import { z } from "zod";
import type { NextRequest } from "next/server";

export const reportQuerySchema = z.object({
  storeId: z.cuid2().optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
}).refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: "Report start date cannot be later than end date",
});

export function parseReportQuery(request: NextRequest, schema: typeof reportQuerySchema) {
  const result = schema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!result.success) return { success: false as const, errors: result.error.flatten() };
  return {
    success: true as const,
    data: {
      storeId: result.data.storeId,
      from: result.data.from ? new Date(result.data.from) : undefined,
      to: result.data.to ? new Date(result.data.to) : undefined,
    },
  };
}
