
import "server-only";

import type { NextRequest, NextResponse } from "next/server";

import { requireAuth } from "../auth/guard";
import { findTenantById } from "../repositories/core/tenant.repo";
import AppError from "../utils/error";
import { errorHandler } from "./error-handler";

type TenantContext = {
  tenantId: string;
};

export type TenantHandler = (
  request: NextRequest,
  tenant: TenantContext,
) => Promise<NextResponse>;

/** Require an authenticated session and an active tenant. */
export const withTenant = (handler: TenantHandler) => {
  return async (request: NextRequest): Promise<NextResponse> => {
    try {
      const user = await requireAuth();

      const tenant = await findTenantById(user.organizationId);

      if (!tenant || !tenant.isActive || tenant.deletedAt) {
        throw new AppError("Tenant not found or inactive", 403);
      }

      return await handler(request, {
        tenantId: tenant.id,
      });
    } catch (error) {
      return errorHandler(error);
    }
  };
};
