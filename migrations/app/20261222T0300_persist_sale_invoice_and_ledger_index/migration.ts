#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/1223aa0482778b50ee2fabd230e53785ff0902c7a4a78a6a93b34540764b2e21/contract';
import endContract from '../../snapshots/1223aa0482778b50ee2fabd230e53785ff0902c7a4a78a6a93b34540764b2e21/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/a2663f04e36002364470987cb3d5db052fcb517a1c3431038299c46278dd3b4d/contract';
import startContract from '../../snapshots/a2663f04e36002364470987cb3d5db052fcb517a1c3431038299c46278dd3b4d/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Sale',
        column: col('invoiceNumber', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'Sale',
        constraint: 'Sale_tenantId_storeId_invoiceNumber_key',
        columns: ['tenantId', 'storeId', 'invoiceNumber'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'StockLedger',
        index: 'StockLedger_tenantId_storeId_occurredAt_idx_6d3d25a0',
        columns: ['tenantId', 'storeId', 'occurredAt'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
