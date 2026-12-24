#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/873d0ac65adaeb18861ec6bfa08377b495fddf895614be753f8075010f1ee5ff/contract';
import startContract from '../../snapshots/873d0ac65adaeb18861ec6bfa08377b495fddf895614be753f8075010f1ee5ff/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/9eb39a4cc8760e6c6e2688abb07f737919ccbd799e01fda4eaa16dd4e4924874/contract';
import endContract from '../../snapshots/9eb39a4cc8760e6c6e2688abb07f737919ccbd799e01fda4eaa16dd4e4924874/contract.json' with { type: 'json' };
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
        table: 'GstExportArtifact',
        columns: [
          col('content', 'bytea', { notNull: true, codecRef: { codecId: 'pg/bytea@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('format', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('fromDate', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('storeId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('toDate', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'GstExportArtifact_format_check_321e9b3d',
            sql`"format" IN ('JSON', 'CSV', 'XLSX')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('channel', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lastError', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('providerMessageId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('saleId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('sentAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('status', 'text', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('storeId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'ReceiptChannelDelivery_channel_check_0efa4255',
            sql`"channel" IN ('EMAIL', 'SMS', 'WHATSAPP')`,
          ),
          checkExpression(
            'ReceiptChannelDelivery_status_check_cbc544c0',
            sql`"status" IN ('PENDING', 'SENT', 'FAILED')`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'GstExportArtifact',
        constraint: 'GstExportArtifact_tenantId_storeId_fromDate_toDate_format_key',
        columns: ['tenantId', 'storeId', 'fromDate', 'toDate', 'format'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'GstExportArtifact',
        constraint: 'GstExportArtifact_id_tenantId_storeId_key',
        columns: ['id', 'tenantId', 'storeId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        constraint: 'ReceiptChannelDelivery_tenantId_saleId_channel_key',
        columns: ['tenantId', 'saleId', 'channel'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'GstExportArtifact',
        index: 'GstExportArtifact_storeId_tenantId_idx_faf6d451',
        columns: ['storeId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'GstExportArtifact',
        index: 'GstExportArtifact_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'GstExportArtifact',
        index: 'GstExportArtifact_tenantId_storeId_createdAt_idx_720c885d',
        columns: ['tenantId', 'storeId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        index: 'ReceiptChannelDelivery_saleId_tenantId_idx_ebba7b76',
        columns: ['saleId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        index: 'ReceiptChannelDelivery_status_createdAt_idx_58610442',
        columns: ['status', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        index: 'ReceiptChannelDelivery_storeId_tenantId_idx_faf6d451',
        columns: ['storeId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        index: 'ReceiptChannelDelivery_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        index: 'ReceiptChannelDelivery_tenantId_storeId_createdAt_idx_720c885d',
        columns: ['tenantId', 'storeId', 'createdAt'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'GstExportArtifact',
        foreignKey: {
          name: 'GstExportArtifact_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'GstExportArtifact',
        foreignKey: {
          name: 'GstExportArtifact_storeId_tenantId_fkey',
          columns: ['storeId', 'tenantId'],
          references: { schema: 'public', table: 'Store', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        foreignKey: {
          name: 'ReceiptChannelDelivery_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        foreignKey: {
          name: 'ReceiptChannelDelivery_storeId_tenantId_fkey',
          columns: ['storeId', 'tenantId'],
          references: { schema: 'public', table: 'Store', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        foreignKey: {
          name: 'ReceiptChannelDelivery_saleId_tenantId_fkey',
          columns: ['saleId', 'tenantId'],
          references: { schema: 'public', table: 'Sale', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
