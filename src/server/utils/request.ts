import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { z, type ZodType } from "zod";

type ParseResult<S extends ZodType> =
  | { ok: true; data: z.output<S> }
  | { ok: false; response: NextResponse };

export const parseJsonBody = async <S extends z.ZodType>(
  request: NextRequest,
  schema: S,
): Promise<ParseResult<S>> => {
  let body: unknown;

  const maxBytes = 1_048_576;
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, response: NextResponse.json(
      { success: false, message: "Request body too large" }, { status: 413 },
    ) };
  }

  try {
    if (!request.body) throw new Error("Missing request body");
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        return { ok: false, response: NextResponse.json(
          { success: false, message: "Request body too large" }, { status: 413 },
        ) };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: "Invalid JSON body" },
        { status: 400 },
      ),
    };
  }

  const validation = schema.safeParse(body);

  if (!validation.success) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          message: "Validation failed",
          errors: validation.error.flatten(),
        },
        { status: 400 },
      ),
    };
  }

  return { ok: true, data: validation.data };
};

type Cuid2ParamResult =
  | { ok: true; data: string }
  | { ok: false; response: NextResponse };

export const parseCuid2Param = (
  value: string,
  label: string,
): Cuid2ParamResult => {
  const validation = z.cuid2().safeParse(value);

  if (!validation.success) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: `Invalid ${label}` },
        { status: 400 },
      ),
    };
  }

  return { ok: true, data: validation.data };
};
