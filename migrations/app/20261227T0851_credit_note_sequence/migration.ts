#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/8bd31d4d8fd3a5c725388412101ec4b6d4975f1addfa8949c6fde9c50524197d/contract';
import startContract from '../../snapshots/8bd31d4d8fd3a5c725388412101ec4b6d4975f1addfa8949c6fde9c50524197d/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/dff71ceaa6c0c8aa73538dd3836fe1f72378e8085aa048fc7c6e2bbb13afde62/contract';
import endContract from '../../snapshots/dff71ceaa6c0c8aa73538dd3836fe1f72378e8085aa048fc7c6e2bbb13afde62/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, primaryKey } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'CreditNoteSequence',
        columns: [
          col('financialYear', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('lastNumber', 'int4', {
            notNull: true,
            default: lit(0),
            codecRef: { codecId: 'pg/int4@1' },
          }),
          col('storeId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('tenantId', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('updatedAt', 'timestamptz(3)', {
            notNull: true,
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addUnique({
        schema: 'public',
        table: 'CreditNoteSequence',
        constraint: 'CreditNoteSequence_storeId_financialYear_key',
        columns: ['storeId', 'financialYear'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'CreditNoteSequence',
        index: 'CreditNoteSequence_storeId_tenantId_idx_faf6d451',
        columns: ['storeId', 'tenantId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CreditNoteSequence',
        foreignKey: {
          name: 'CreditNoteSequence_storeId_tenantId_fkey',
          columns: ['storeId', 'tenantId'],
          references: { schema: 'public', table: 'Store', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
