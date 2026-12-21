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

  try {
    body = await request.json();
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