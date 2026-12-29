#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/a0a7c59b7e086def0190817a56ff06b8fbfe60093b44acff0bff52ac03e0116a/contract';
import startContract from '../../snapshots/a0a7c59b7e086def0190817a56ff06b8fbfe60093b44acff0bff52ac03e0116a/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/b966b61f1d8b8c2a8722c471a2f47cc1674d6578aab5d22e0a26dcc631725e4c/contract';
import endContract from '../../snapshots/b966b61f1d8b8c2a8722c471a2f47cc1674d6578aab5d22e0a26dcc631725e4c/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Sale',
        column: col('placeOfSupplyStateCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'SaleLine',
        column: col('cgstAmount', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'SaleLine',
        column: col('hsnCode', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'SaleLine',
        column: col('igstAmount', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'SaleLine',
        column: col('purchaseCost', 'int4', { codecRef: { codecId: 'pg/int4@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'SaleLine',
        column: col('sgstAmount', 'int4', {
          notNull: true,
          default: lit(0),
          codecRef: { codecId: 'pg/int4@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'SaleReturn',
        column: col('creditNoteNumber', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'SaleReturn',
        constraint: 'SaleReturn_tenantId_storeId_creditNoteNumber_key',
        columns: ['tenantId', 'storeId', 'creditNoteNumber'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
