#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/d5b465145595d1dfd0dc43f61438ac41ad3e2dc862c1ebc9a176b20c14277c5b/contract';
import endContract from '../../snapshots/d5b465145595d1dfd0dc43f61438ac41ad3e2dc862c1ebc9a176b20c14277c5b/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/dcd45c857ed6de20a0c424c4b366cb39dba9e50ee0cd582f00d57984101ee417/contract';
import startContract from '../../snapshots/dcd45c857ed6de20a0c424c4b366cb39dba9e50ee0cd582f00d57984101ee417/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  col,
  fn,
  lit,
  primaryKey,
  sql,
} from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropConstraint({
        schema: 'public',
        table: 'Payment',
        constraint: 'Payment_clientId_key',
      }),
      this.dropCheckConstraint({
        schema: 'public',
        table: 'StockLedger',
        constraint: 'StockLedger_reason_check_0fe5e737',
      }),
      this.createTable({
        schema: 'public',
        table: 'PaymentWebhookEvent',
        columns: [
          col('eventId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payloadHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('processedAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('provider', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Customer',
        column: col('creditLimit', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Purchase',
        column: col('clientId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Purchase',
        column: col('requestHash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'Payment',
        constraint: 'Payment_tenantId_storeId_clientId_key',
        columns: ['tenantId', 'storeId', 'clientId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PaymentWebhookEvent',
        constraint: 'PaymentWebhookEvent_provider_eventId_key',
        columns: ['provider', 'eventId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Purchase',
        constraint: 'Purchase_tenantId_clientId_key',
        columns: ['tenantId', 'clientId'],
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'StockLedger',
        constraint: 'StockLedger_reason_check_6d9dbbbe',
        expression: sql`"reason" IN ('PURCHASE', 'PURCHASE_RETURN', 'SALE', 'SALE_RETURN', 'MANUAL_ADJUSTMENT', 'SALE_VOID', 'STOCK_COUNT_ADJUSTMENT', 'DAMAGE', 'EXPIRY', 'TRANSFER_IN', 'TRANSFER_OUT', 'OPENING_STOCK')`,
      }),
      this.createIndex({
        schema: 'public',
        table: 'PaymentWebhookEvent',
        index: 'PaymentWebhookEvent_processedAt_idx_e83f4a54',
        columns: ['processedAt'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
