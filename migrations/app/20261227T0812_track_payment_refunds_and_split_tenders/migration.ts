#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/8bd31d4d8fd3a5c725388412101ec4b6d4975f1addfa8949c6fde9c50524197d/contract';
import endContract from '../../snapshots/8bd31d4d8fd3a5c725388412101ec4b6d4975f1addfa8949c6fde9c50524197d/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/b966b61f1d8b8c2a8722c471a2f47cc1674d6578aab5d22e0a26dcc631725e4c/contract';
import startContract from '../../snapshots/b966b61f1d8b8c2a8722c471a2f47cc1674d6578aab5d22e0a26dcc631725e4c/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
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
      this.createTable({
        schema: 'public',
        table: 'PaymentRefund',
        columns: [
          col('amount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('clientRef', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('confirmationReference', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('confirmedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('confirmedById', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('method', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('paymentId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reference', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('saleId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sourceId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sourceType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('storeId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'PaymentRefund_method_check_ede62451',
            sql`"method" IN ('CASH', 'CARD', 'UPI', 'CREDIT', 'WALLET', 'OTHER')`,
          ),
          checkExpression(
            'PaymentRefund_status_check_c62c2a0e',
            sql`"status" IN ('PENDING', 'COMPLETED')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PaymentRefund',
        constraint: 'PaymentRefund_tenantId_clientRef_key',
        columns: ['tenantId', 'clientRef'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PaymentRefund',
        index: 'PaymentRefund_paymentId_idx_b2fe9a10',
        columns: ['paymentId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PaymentRefund',
        index: 'PaymentRefund_saleId_tenantId_storeId_idx_41eea125',
        columns: ['saleId', 'tenantId', 'storeId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PaymentRefund',
        index: 'PaymentRefund_storeId_tenantId_idx_faf6d451',
        columns: ['storeId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PaymentRefund',
        index: 'PaymentRefund_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PaymentRefund',
        index: 'PaymentRefund_tenantId_saleId_sourceType_idx_651daa8b',
        columns: ['tenantId', 'saleId', 'sourceType'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'PaymentRefund',
        index: 'PaymentRefund_tenantId_storeId_status_createdAt_idx_6860014a',
        columns: ['tenantId', 'storeId', 'status', 'createdAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PaymentRefund',
        foreignKey: {
          name: 'PaymentRefund_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PaymentRefund',
        foreignKey: {
          name: 'PaymentRefund_storeId_tenantId_fkey',
          columns: ['storeId', 'tenantId'],
          references: { schema: 'public', table: 'Store', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PaymentRefund',
        foreignKey: {
          name: 'PaymentRefund_saleId_tenantId_storeId_fkey',
          columns: ['saleId', 'tenantId', 'storeId'],
          references: { schema: 'public', table: 'Sale', columns: ['id', 'tenantId', 'storeId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'PaymentRefund',
        foreignKey: {
          name: 'PaymentRefund_paymentId_fkey',
          columns: ['paymentId'],
          references: { schema: 'public', table: 'Payment', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
