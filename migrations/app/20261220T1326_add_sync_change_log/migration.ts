#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/a2663f04e36002364470987cb3d5db052fcb517a1c3431038299c46278dd3b4d/contract';
import endContract from '../../snapshots/a2663f04e36002364470987cb3d5db052fcb517a1c3431038299c46278dd3b4d/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/c5a778ea7388617666bd5fec18d52cb3ed97dff875eb636bf0a9a2e24f8226b8/contract';
import startContract from '../../snapshots/c5a778ea7388617666bd5fec18d52cb3ed97dff875eb636bf0a9a2e24f8226b8/contract.json' with { type: 'json' };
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
      this.createTable({
        schema: 'public',
        table: 'ExpenseCategory',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('deletedAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('isActive', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('name', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.createTable({
        schema: 'public',
        table: 'SyncChange',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('entityId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('entityType', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('operation', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('payload', 'json', { notNull: true, codecRef: { codecId: 'pg/json@1' } }),
          col('storeId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Expense',
        column: col('categoryId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Expense',
        column: col('deletedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Sale',
        column: col('clientId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Sale',
        column: col('requestHash', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'ExpenseCategory',
        constraint: 'ExpenseCategory_tenantId_name_key',
        columns: ['tenantId', 'name'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ExpenseCategory',
        constraint: 'ExpenseCategory_id_tenantId_key',
        columns: ['id', 'tenantId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'Sale',
        constraint: 'Sale_tenantId_clientId_key',
        columns: ['tenantId', 'clientId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Expense',
        index: 'Expense_categoryId_tenantId_idx_4936216d',
        columns: ['categoryId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Expense',
        index: 'Expense_tenantId_categoryId_idx_bf2f0555',
        columns: ['tenantId', 'categoryId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ExpenseCategory',
        index: 'ExpenseCategory_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ExpenseCategory',
        index: 'ExpenseCategory_tenantId_isActive_idx_b4d0b12b',
        columns: ['tenantId', 'isActive'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SyncChange',
        index: 'SyncChange_storeId_tenantId_idx_faf6d451',
        columns: ['storeId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SyncChange',
        index: 'SyncChange_tenantId_entityType_entityId_createdAt_idx_29ab8b2c',
        columns: ['tenantId', 'entityType', 'entityId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SyncChange',
        index: 'SyncChange_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'SyncChange',
        index: 'SyncChange_tenantId_storeId_createdAt_id_idx_f789944d',
        columns: ['tenantId', 'storeId', 'createdAt', 'id'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ExpenseCategory',
        foreignKey: {
          name: 'ExpenseCategory_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Expense',
        foreignKey: {
          name: 'Expense_categoryId_tenantId_fkey',
          columns: ['categoryId', 'tenantId'],
          references: { schema: 'public', table: 'ExpenseCategory', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SyncChange',
        foreignKey: {
          name: 'SyncChange_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'SyncChange',
        foreignKey: {
          name: 'SyncChange_storeId_tenantId_fkey',
          columns: ['storeId', 'tenantId'],
          references: { schema: 'public', table: 'Store', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
