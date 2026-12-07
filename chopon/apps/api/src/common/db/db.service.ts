import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, types } from 'pg';
import * as schema from '../../db/schema';
import type { Tx } from './tx';

// int8 -> keep as string at driver level; drizzle bigint(mode:'bigint') converts to BigInt.
types.setTypeParser(20, (v) => v);

export type Database = NodePgDatabase<typeof schema>;

@Injectable()
export class DbService implements OnModuleDestroy {
  readonly pool: Pool;
  readonly db: Database;

  constructor() {
    this.pool = new Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DB_POOL_MAX ?? 10) });
    this.db = drizzle(this.pool, { schema });
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  /**
   * Runs fn in a READ COMMITTED transaction with retry on deadlock (40P01) / serialization (40001).
   * House style: explicit row locks via tx.execute(sql`... FOR UPDATE`).
   */
  async tx<T>(fn: (tx: Tx) => Promise<T>, opts: { retries?: number } = {}): Promise<T> {
    const retries = opts.retries ?? 3;
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.db.transaction(fn);
      } catch (e) {
        const code = e?.code ?? e?.cause?.code;
        if (!(code === '40P01' || code === '40001') || attempt >= retries) throw e;
        await new Promise((r) => setTimeout(r, 20 * (attempt + 1) + Math.random() * 30));
      }
    }
  }
}

@Global()
@Module({ providers: [DbService], exports: [DbService] })
export class DbModule {}
