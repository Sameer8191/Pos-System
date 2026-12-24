import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { reportQueue } from "@/src/server/queues";
import { errorHandler } from "@/src/server/middleware/error-handler";

type Context = { params: Promise<{ jobId: string }> };

export const GET = async (request: NextRequest, { params }: Context) => {
  try {
    const storeResult = z.cuid2().safeParse(request.nextUrl.searchParams.get("storeId"));
    const jobId = z.string().trim().min(1).max(200).safeParse((await params).jobId);
    if (!storeResult.success || !jobId.success) {
      return NextResponse.json({ success: false, message: "Invalid export job or store ID" }, { status: 400 });
    }
    const storeId = storeResult.data;
    const user = await requireStorePermission(storeId, "reports:read");
    const job = await reportQueue.getJob(jobId.data);
    if (!job || job.data.tenantId !== user.organizationId || job.data.storeId !== storeId || job.name !== "gst-export") {
      return NextResponse.json({ success: false, message: "Export job not found" }, { status: 404 });
    }
    const state = await job.getState();
    return NextResponse.json({
      success: true,
      data: {
        jobId: job.id,
        state,
        ...(state === "completed" ? { result: job.returnvalue } : {}),
        ...(state === "failed" ? { error: "GST export failed" } : {}),
      },
    });
  } catch (error) { return errorHandler(error); }
};
