import { NextRequest, NextResponse } from "next/server";
import { rateLimiting } from "./server/middleware/rate-limit";

export async function proxy(request: NextRequest) {
  if (["/api/webhooks/razorpay", "/api/webhooks/whatsapp"].includes(request.nextUrl.pathname)) {
    const headers = new Headers(request.headers);
    headers.set("x-next-rate-limit-checked", "1");
    return NextResponse.next({ request: { headers } });
  }
  const isMutation = ["POST", "PUT", "PATCH", "DELETE"].includes(request.method);
  const isExpensiveReportRead = request.method === "GET" &&
    /^\/api\/reports(?:\/|$)/.test(request.nextUrl.pathname);
  if (!isMutation && !isExpensiveReportRead) {
    return NextResponse.next();
  }
  const limited = await rateLimiting(request);
  if (limited) return limited;
  const headers = new Headers(request.headers);
  headers.set("x-next-rate-limit-checked", "1");
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: ["/api/:path*"] };
