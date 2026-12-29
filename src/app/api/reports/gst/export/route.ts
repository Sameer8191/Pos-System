import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { addReportJob } from "@/src/server/queues/producers";
import { WORKER_JOB_NAMES } from "@/src/server/queues";
import { parseJsonBody } from "@/src/server/utils/request";

const exportSchema = z.object({
  storeId: z.cuid2(),
  fromDate: z.iso.date(),
  toDate: z.iso.date(),
  format: z.enum(["JSON", "CSV", "XLSX"]).default("CSV"),
}).refine((value) => value.fromDate <= value.toDate, {
  message: "fromDate must be before or equal to toDate",
  path: ["toDate"],
});

export async function POST(request: NextRequest) {
  try {
    assertSafeOrigin(request);
    const parsed = await parseJsonBody(request, exportSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "reports:read");
    const requestId = randomUUID();
    const job = await addReportJob(
      WORKER_JOB_NAMES.GST_EXPORT,
      { ...parsed.data, tenantId: user.organizationId, requestId },
      { jobId: `gst-${user.organizationId}-${parsed.data.storeId}-${parsed.data.fromDate}-${parsed.data.toDate}-${parsed.data.format}-${requestId}` },
    );
    return NextResponse.json({
      success: true,
      data: {
        jobId: job.id,
        status: "QUEUED",
        statusUrl: `/api/reports/gst/export-jobs/${job.id}?storeId=${encodeURIComponent(parsed.data.storeId)}`,
      },
    }, { status: 202 });
  } catch (error) {
    return errorHandler(error);
  }
}
