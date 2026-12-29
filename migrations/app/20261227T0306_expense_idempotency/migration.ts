#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/a0a7c59b7e086def0190817a56ff06b8fbfe60093b44acff0bff52ac03e0116a/contract';
import endContract from '../../snapshots/a0a7c59b7e086def0190817a56ff06b8fbfe60093b44acff0bff52ac03e0116a/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/e138e74a2485a0ba1b1b8b5b953fb75709bf3638b46494bb7064228af794f359/contract';
import startContract from '../../snapshots/e138e74a2485a0ba1b1b8b5b953fb75709bf3638b46494bb7064228af794f359/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Expense',
        column: col('clientRef', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'Expense',
        constraint: 'Expense_tenantId_clientRef_key',
        columns: ['tenantId', 'clientRef'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
