#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/5f4e58502c7b7c5934ac049425cd042be7459473434a98eb8f653ad6b1146bcd/contract';
import startContract from '../../snapshots/5f4e58502c7b7c5934ac049425cd042be7459473434a98eb8f653ad6b1146bcd/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/dcd45c857ed6de20a0c424c4b366cb39dba9e50ee0cd582f00d57984101ee417/contract';
import endContract from '../../snapshots/dcd45c857ed6de20a0c424c4b366cb39dba9e50ee0cd582f00d57984101ee417/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'SaleReturn',
        columns: [
          col('actorId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('cashRefundAmount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('clientId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('reason', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('refundAmount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('saleId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('storeId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'SaleReturnLine',
        columns: [
          col('amount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('quantity', 'numeric(14,3)', {
            notNull: true,
            codecRef: { codecId: 'pg/numeric@1', typeParams: { precision: 14, scale: 3 } },
          }),
          col('saleLineId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('saleReturnId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('taxAmount', 'int4', { notNull: true, codecRef: { codecId: 'pg/int4@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'SaleLine',
        constraint: 'SaleLine_id_tenantId_key',
        columns: ['id', 'tenantId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'SaleReturn',
        constraint: 'SaleReturn_id_tenantId_key',
        columns: ['id', 'tenantId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'SaleReturn',
        constraint: 'SaleReturn_tenantId_storeId_clientId_key',
        columns: ['tenantId', 'storeId', 'clientId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleReturn',
        index: 'SaleReturn_actorId_tenantId_idx_f1980a09',
        columns: ['actorId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleReturn',
        index: 'SaleReturn_saleId_tenantId_storeId_idx_41eea125',
        columns: ['saleId', 'tenantId', 'storeId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleReturn',
        index: 'SaleReturn_storeId_tenantId_idx_faf6d451',
        columns: ['storeId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleReturn',
        index: 'SaleReturn_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleReturn',
        index: 'SaleReturn_tenantId_saleId_createdAt_idx_b8264eac',
        columns: ['tenantId', 'saleId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleReturnLine',
        index: 'SaleReturnLine_saleLineId_tenantId_idx_4eb9b6b3',
        columns: ['saleLineId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleReturnLine',
        index: 'SaleReturnLine_saleReturnId_tenantId_idx_523fe8aa',
        columns: ['saleReturnId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleReturnLine',
        index: 'SaleReturnLine_tenantId_saleLineId_idx_8ee78ce6',
        columns: ['tenantId', 'saleLineId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SaleReturnLine',
        index: 'SaleReturnLine_tenantId_saleReturnId_idx_751e0787',
        columns: ['tenantId', 'saleReturnId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SaleReturn',
        foreignKey: {
          name: 'SaleReturn_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SaleReturn',
        foreignKey: {
          name: 'SaleReturn_storeId_tenantId_fkey',
          columns: ['storeId', 'tenantId'],
          references: { schema: 'public', table: 'Store', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SaleReturn',
        foreignKey: {
          name: 'SaleReturn_saleId_tenantId_storeId_fkey',
          columns: ['saleId', 'tenantId', 'storeId'],
          references: { schema: 'public', table: 'Sale', columns: ['id', 'tenantId', 'storeId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SaleReturn',
        foreignKey: {
          name: 'SaleReturn_actorId_tenantId_fkey',
          columns: ['actorId', 'tenantId'],
          references: { schema: 'public', table: 'User', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SaleReturnLine',
        foreignKey: {
          name: 'SaleReturnLine_saleReturnId_tenantId_fkey',
          columns: ['saleReturnId', 'tenantId'],
          references: { schema: 'public', table: 'SaleReturn', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SaleReturnLine',
        foreignKey: {
          name: 'SaleReturnLine_saleLineId_tenantId_fkey',
          columns: ['saleLineId', 'tenantId'],
          references: { schema: 'public', table: 'SaleLine', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
