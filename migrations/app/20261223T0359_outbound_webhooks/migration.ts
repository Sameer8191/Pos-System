#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/873d0ac65adaeb18861ec6bfa08377b495fddf895614be753f8075010f1ee5ff/contract';
import endContract from '../../snapshots/873d0ac65adaeb18861ec6bfa08377b495fddf895614be753f8075010f1ee5ff/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a06801b00e85e30c7b5c1551dcb7fd5b0701b1e52efdca2692467335d2fd9aa7/contract';
import startContract from '../../snapshots/a06801b00e85e30c7b5c1551dcb7fd5b0701b1e52efdca2692467335d2fd9aa7/contract.json' with { type: 'json' };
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
        table: 'WebhookDelivery',
        columns: [
          col('attempts', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('deliveredAt', 'timestamptz(3)', {
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('endpointId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('event', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lastError', 'text', { codecRef: { codecId: 'pg/text@1' } }),
          col('lastStatusCode', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
          col('nextAttemptAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('payload', 'json', { notNull: true, codecRef: { codecId: 'pg/json@1' } }),
          col('status', 'text', {
            notNull: true,
            default: lit('PENDING'),
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'WebhookDelivery_status_check_bda65d40',
            sql`"status" IN ('PENDING', 'DELIVERED', 'FAILED')`,
          ),
        ],
      }),
      this.createTable({
        schema: 'public',
        table: 'WebhookEndpoint',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('events', 'text[]', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1', many: true },
          }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('isActive', 'bool', {
            notNull: true,
            default: lit(true),
            codecRef: { codecId: 'pg/bool@1' },
          }),
          col('secret', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('url', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
        ],
        constraints: [
          primaryKey(['id']),
          checkExpression(
            'WebhookEndpoint_events_elem_not_null_3fea1ac8',
            sql`array_position("events", NULL) IS NULL`,
          ),
        ],
      }),
      this.addUnique({
        schema: 'public',
        table: 'WebhookDelivery',
        constraint: 'WebhookDelivery_id_tenantId_key',
        columns: ['id', 'tenantId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'WebhookEndpoint',
        constraint: 'WebhookEndpoint_id_tenantId_key',
        columns: ['id', 'tenantId'],
      }),
      this.addUnique({
        schema: 'public',
        table: 'WebhookEndpoint',
        constraint: 'WebhookEndpoint_tenantId_url_key',
        columns: ['tenantId', 'url'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'WebhookDelivery',
        index: 'WebhookDelivery_endpointId_tenantId_idx_d9f207ea',
        columns: ['endpointId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'WebhookDelivery',
        index: 'WebhookDelivery_status_nextAttemptAt_idx_8ba20615',
        columns: ['status', 'nextAttemptAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'WebhookDelivery',
        index: 'WebhookDelivery_tenantId_endpointId_createdAt_idx_aef9f0cf',
        columns: ['tenantId', 'endpointId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'WebhookDelivery',
        index: 'WebhookDelivery_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'WebhookEndpoint',
        index: 'WebhookEndpoint_tenantId_idx_c93ed4f1',
        columns: ['tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'WebhookEndpoint',
        index: 'WebhookEndpoint_tenantId_isActive_idx_b4d0b12b',
        columns: ['tenantId', 'isActive'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'WebhookDelivery',
        foreignKey: {
          name: 'WebhookDelivery_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'WebhookDelivery',
        foreignKey: {
          name: 'WebhookDelivery_endpointId_tenantId_fkey',
          columns: ['endpointId', 'tenantId'],
          references: { schema: 'public', table: 'WebhookEndpoint', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'WebhookEndpoint',
        foreignKey: {
          name: 'WebhookEndpoint_tenantId_fkey',
          columns: ['tenantId'],
          references: { schema: 'public', table: 'Tenant', columns: ['id'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
