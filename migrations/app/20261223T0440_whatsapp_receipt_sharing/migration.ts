#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/5f4e58502c7b7c5934ac049425cd042be7459473434a98eb8f653ad6b1146bcd/contract';
import endContract from '../../snapshots/5f4e58502c7b7c5934ac049425cd042be7459473434a98eb8f653ad6b1146bcd/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/9eb39a4cc8760e6c6e2688abb07f737919ccbd799e01fda4eaa16dd4e4924874/contract';
import startContract from '../../snapshots/9eb39a4cc8760e6c6e2688abb07f737919ccbd799e01fda4eaa16dd4e4924874/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.dropCheckConstraint({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        constraint: 'ReceiptChannelDelivery_status_check_cbc544c0',
      }),
      this.addColumn({
        schema: 'public',
        table: 'Customer',
        column: col('whatsappReceiptOptIn', 'bool', {
          notNull: true,
          default: lit(false),
          codecRef: { codecId: 'pg/bool@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Customer',
        column: col('whatsappReceiptOptInAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        column: col('deliveredAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        column: col('failedAt', 'timestamptz(3)', {
          codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
        }),
      }),
      this.addCheckConstraint({
        schema: 'public',
        table: 'ReceiptChannelDelivery',
        constraint: 'ReceiptChannelDelivery_status_check_3c607dd6',
        expression: sql`"status" IN ('PENDING', 'SENT', 'DELIVERED', 'FAILED')`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
