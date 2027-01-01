import "server-only";
import 'dotenv/config';
import postgres from '@prisma/orm-postgres/runtime';
import { contractFromJson } from '@prisma/orm-postgres/static';
import type { Contract } from './contract.d';
import contractJson from './contract.json' with { type: 'json' };
import { env } from '../lib/env';

export const contract = contractFromJson<Contract>(contractJson);

const parsedUrl = new URL(env.databaseUrl);

console.log("[DB CONNECTION]", {
  hostname: parsedUrl.hostname,
  database: parsedUrl.pathname,
  sslmode: parsedUrl.searchParams.get("sslmode"),
});

export const db = postgres({
  contract,
  url: env.databaseUrl,
});

export type DbClient = Pick<typeof db, "orm">;

export type Tx = Parameters<
  Parameters<typeof db.transaction>[0]
>[0];
