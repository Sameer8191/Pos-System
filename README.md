# POS System

Backend-first point-of-sale application built with Next.js App Router, TypeScript, Zod, Prisma ORM 8 for PostgreSQL, Redis rate limiting, and Pino logging.

## Requirements

- Node.js 20 or newer
- PostgreSQL 15 or newer
- Redis

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `REDIS_URL`, and a random `JWT_SECRET` of at least 32 bytes.
3. Review the Prisma migration plan against the target database before applying it. The current migration is pending because the existing migration reference includes a legacy `User.username` column that may contain data; inspect the database and decide how to preserve it first.
4. Start the app with `npm run dev`.

The health endpoint is available at `/api/health`. Protected routes use HTTP-only access and refresh cookies. In production, set `TRUSTED_PROXY_HOPS` to the number of proxies that append to `X-Forwarded-For`, and set `TRUSTED_ORIGINS` to any additional trusted browser origins.

## Backend conventions

- Prices and payment amounts are integer paise. GST rates are integer basis points (`1800` means 18%).
- A sale request contains product IDs, whole quantities, a store, a payment method, and the amount paid. The server reloads prices and tax rates from the catalog.
- Stock changes are written to an append-only ledger and update a per-store balance in a serializable transaction. Stock cannot fall below zero.
- Tenant owners and admins have tenant-wide access. Store managers and cashiers require an active store assignment and the relevant store permission.
- Request bodies are validated with strict Zod schemas. Tenant identity is taken from the authenticated session.

## Current API areas

- Authentication: `/api/auth/login`, `/api/auth/refresh`, `/api/auth/logout`
- Catalog: `/api/products`, `/api/categories`, `/api/units`, `/api/tax-rates`
- Stores and users: `/api/stores`, `/api/users`
- Customers: `/api/customers`
- Sales: `POST /api/sales`
- Inventory: `POST /api/stock/adjustments`
