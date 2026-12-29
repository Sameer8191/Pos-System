import "server-only";

import type { Job } from "bullmq";
import { z } from "zod";

// Supported GST export formats
export const GST_EXPORT_FORMATS = ["JSON", "CSV", "XLSX"] as const;

// Job payload validation
export const gstExportJobSchema = z
  .object({
    tenantId: z.string().min(1),
    storeId: z.string().min(1),
    requestId: z.string().uuid(),

    // Reporting period
    fromDate: z.iso.date(),
    toDate: z.iso.date(),

    // Export format
    format: z.enum(GST_EXPORT_FORMATS).default("CSV"),
  })
  .refine((data) => data.fromDate <= data.toDate, {
    message: "fromDate must be before or equal to toDate",
    path: ["toDate"],
  });

// Job data type
export type GstExportJobData = z.infer<typeof gstExportJobSchema>;

// Job result
export type GstExportJobResult = {
  storeId: string;
  fromDate: string;
  toDate: string;
  format: (typeof GST_EXPORT_FORMATS)[number];
  status: "GENERATED";
  exportId: string;
  downloadUrl?: string;
};

// GST export handler dependency
export type GstExportHandler = (
  data: GstExportJobData,
) => Promise<GstExportJobResult>;

// Job processor
export const createGstExportProcessor = (
  generateGstExport: GstExportHandler,
) => {
  return async (job: Job<GstExportJobData>): Promise<GstExportJobResult> => {
    // Validate incoming job data
    const validatedData = gstExportJobSchema.parse(job.data);

    // Update job progress
    await job.updateProgress(10);

    // Generate GST export
    const result = await generateGstExport(validatedData);

    // Update job progress
    await job.updateProgress(100);

    return result;
  };
};
