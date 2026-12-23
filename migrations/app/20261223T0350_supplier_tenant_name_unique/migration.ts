#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/0fcb66e28b9b5698ab4ba96c301f9769bdb4d4d24c2fe027643e1835b186ada6/contract';
import startContract from '../../snapshots/0fcb66e28b9b5698ab4ba96c301f9769bdb4d4d24c2fe027643e1835b186ada6/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/a06801b00e85e30c7b5c1551dcb7fd5b0701b1e52efdca2692467335d2fd9aa7/contract';
import endContract from '../../snapshots/a06801b00e85e30c7b5c1551dcb7fd5b0701b1e52efdca2692467335d2fd9aa7/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropIndex({
        schema: 'public',
        table: 'Supplier',
        index: 'Supplier_tenantId_name_idx_ff85d432',
      }),
      this.addUnique({
        schema: 'public',
        table: 'Supplier',
        constraint: 'Supplier_tenantId_name_key',
        columns: ['tenantId', 'name'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
