#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/d5b465145595d1dfd0dc43f61438ac41ad3e2dc862c1ebc9a176b20c14277c5b/contract';
import startContract from '../../snapshots/d5b465145595d1dfd0dc43f61438ac41ad3e2dc862c1ebc9a176b20c14277c5b/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/e138e74a2485a0ba1b1b8b5b953fb75709bf3638b46494bb7064228af794f359/contract';
import endContract from '../../snapshots/e138e74a2485a0ba1b1b8b5b953fb75709bf3638b46494bb7064228af794f359/contract.json' with { type: 'json' };
import {
  Migration,
  MigrationCLI,
  checkExpression,
  col,
  fn,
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
        table: 'SupplierPayment',
        columns: [
          col('actorId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('amount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('clientId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('method', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('purchaseId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reference', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('storeId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'SupplierPayment_method_check_ede62451',
            sql`"method" IN ('CASH', 'CARD', 'UPI', 'CREDIT', 'WALLET', 'OTHER')`,
          ),
        ],
      }),
      this.addColumn({
        schema: 'public',
        table: 'GoodsReceipt',
        column: col('clientId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'GoodsReceipt',
        column: col('requestHash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'PurchaseReturn',
        column: col('clientId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'PurchaseReturn',
        column: col('requestHash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'GoodsReceipt',
        constraint: 'GoodsReceipt_tenantId_clientId_key',
        columns: ['tenantId', 'clientId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'PurchaseReturn',
        constraint: 'PurchaseReturn_tenantId_clientId_key',
        columns: ['tenantId', 'clientId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'SupplierPayment',
        constraint: 'SupplierPayment_id_tenantId_key',
        columns: ['id', 'tenantId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'SupplierPayment',
        constraint: 'SupplierPayment_tenantId_storeId_clientId_key',
        columns: ['tenantId', 'storeId', 'clientId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SupplierPayment',
        index: 'SupplierPayment_actorId_tenantId_idx_f1980a09',
        columns: ['actorId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SupplierPayment',
        index: 'SupplierPayment_purchaseId_tenantId_idx_4f21aabf',
        columns: ['purchaseId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SupplierPayment',
        index: 'SupplierPayment_storeId_tenantId_idx_faf6d451',
        columns: ['storeId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SupplierPayment',
        index: 'SupplierPayment_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SupplierPayment',
        index: 'SupplierPayment_tenantId_purchaseId_createdAt_idx_b562c83d',
        columns: ['tenantId', 'purchaseId', 'createdAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SupplierPayment',
        foreignKey: {
          name: 'SupplierPayment_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SupplierPayment',
        foreignKey: {
          name: 'SupplierPayment_purchaseId_tenantId_fkey',
          columns: ['purchaseId', 'tenantId'],
          references: { schema: 'public', table: 'Purchase', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SupplierPayment',
        foreignKey: {
          name: 'SupplierPayment_storeId_tenantId_fkey',
          columns: ['storeId', 'tenantId'],
          references: { schema: 'public', table: 'Store', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SupplierPayment',
        foreignKey: {
          name: 'SupplierPayment_actorId_tenantId_fkey',
          columns: ['actorId', 'tenantId'],
          references: { schema: 'public', table: 'User', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
