#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/1223aa0482778b50ee2fabd230e53785ff0902c7a4a78a6a93b34540764b2e21/contract';
import startContract from '../../snapshots/1223aa0482778b50ee2fabd230e53785ff0902c7a4a78a6a93b34540764b2e21/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/ed9bcfaa943c00a4e4b66e44ce06d6595e27cfd829e7b1485c68c60291b2cabc/contract';
import endContract from '../../snapshots/ed9bcfaa943c00a4e4b66e44ce06d6595e27cfd829e7b1485c68c60291b2cabc/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'CashTransaction',
        column: col('shiftId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Sale',
        column: col('shiftId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'CashTransaction',
        index: 'CashTransaction_shiftId_tenantId_idx_8c79f343',
        columns: ['shiftId', 'tenantId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'Sale',
        index: 'Sale_shiftId_tenantId_idx_8c79f343',
        columns: ['shiftId', 'tenantId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'CashTransaction',
        foreignKey: {
          name: 'CashTransaction_shiftId_tenantId_fkey',
          columns: ['shiftId', 'tenantId'],
          references: { schema: 'public', table: 'Shift', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Sale',
        foreignKey: {
          name: 'Sale_shiftId_tenantId_fkey',
          columns: ['shiftId', 'tenantId'],
          references: { schema: 'public', table: 'Shift', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
