#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/0fcb66e28b9b5698ab4ba96c301f9769bdb4d4d24c2fe027643e1835b186ada6/contract';
import endContract from '../../snapshots/0fcb66e28b9b5698ab4ba96c301f9769bdb4d4d24c2fe027643e1835b186ada6/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/ed9bcfaa943c00a4e4b66e44ce06d6595e27cfd829e7b1485c68c60291b2cabc/contract';
import startContract from '../../snapshots/ed9bcfaa943c00a4e4b66e44ce06d6595e27cfd829e7b1485c68c60291b2cabc/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Session',
        column: col('storeId', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.createIndex({
        schema: 'public',
        table: 'Session',
        index: 'Session_storeId_tenantId_idx_faf6d451',
        columns: ['storeId', 'tenantId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'Session',
        foreignKey: {
          name: 'Session_storeId_tenantId_fkey',
          columns: ['storeId', 'tenantId'],
          references: { schema: 'public', table: 'Store', columns: ['id', 'tenantId'] },
          onDelete: 'restrict',
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
