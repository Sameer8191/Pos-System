# POS System

Backend-first point-of-sale application built with Next.js App Router, TypeScript, Zod, Prisma ORM 8 for PostgreSQL, Redis rate limiting, and Pino logging.

## Requirements

- Node.js 20 or newer
- PostgreSQL 15 or newer
- Redis

## Local setup

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL`, `REDIS_URL`, and a random `JWT_SECRET` of at least 32 bytes. `REDIS_URL` is required; the application does not fall back to a local Redis instance.
3. Review the Prisma migration plan against the target database before applying it. The migration retains the legacy `User.username` column, so it does not drop existing username data. Existing users without a tenant are assigned to a `default` tenant by the migration backfill; review that mapping for your deployment before applying it.
4. Start the app with `npm run dev`.

The health endpoint is available at `/api/health`. Protected routes use HTTP-only access and refresh cookies. In production, set `TRUSTED_PROXY_HOPS` to the number of proxies that append to `X-Forwarded-For`, and set `TRUSTED_ORIGINS` to any additional trusted browser origins.

## Backend conventions

- Prices and payment amounts are integer paise. GST rates are integer basis points (`1800` means 18%).
- A sale request contains product IDs, whole quantities, a store, a payment method, and the amount paid. The server reloads prices and tax rates from the catalog.
- Stock changes are written to an append-only ledger and update a per-store balance in a serializable transaction. Stock cannot fall below zero.
- Tenant owners and admins have tenant-wide access. Store managers and cashiers require an active store assignment and the relevant store permission.
- The shift model supports one open till per store. Stores with multiple physical tills should use separate stores until shifts are assigned to terminals.
- Request bodies are validated with strict Zod schemas. Tenant identity is taken from the authenticated session.

## API routes

The API is organized under `src/app/api`; it currently exposes routes for authentication, audit logs, cash management, catalog, customer ledgers, customers, expenses, health, inventory, invoices, payments, products, purchases, receipts, reports, returns, sales, settings, shifts, stock adjustments, stores, suppliers, sync, tax rates, tenants, units, and users. Purchase APIs support draft cancellation, supplier payments, receiving, and returns; cancellation is limited to unpaid drafts.

## Background worker

Run `npm run worker` with `.env` present. By default it loads `worker/handlers.ts`. Receipt delivery and low-stock alerts require provider adapters; stock snapshots, GST exports, and webhook retries currently fail with explicit configuration errors because the application has no persistence/delivery implementation for those features. Daily summaries are calculated from the sales report service but are not persisted. Set `WORKER_HANDLERS_MODULE` only when supplying a replacement handler module.
