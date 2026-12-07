import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DbService } from '../../common/db/db.service';

export interface ReconciliationMismatch {
  accountId: string;
  code: string;
  orgId: string | null;
  cached: bigint;
  computed: bigint;
}

export interface ReconciliationResult {
  ok: boolean;
  worldId: string;
  sumOfBalances: bigint; // must be 0n (double entry)
  sumOfPostings: bigint; // must be 0n
  accounts: number;
  mismatches: ReconciliationMismatch[];
}

/** Daily ledger check (DATABASE.md §3.1, ECONOMY.md §2): SUM(balance)=0 and balance = SUM(postings) per account. */
@Injectable()
export class ReconciliationService {
  constructor(private readonly dbService: DbService) {}

  async reconcile(worldId: string): Promise<ReconciliationResult> {
    // One consistent snapshot for both queries.
    return this.dbService.db.transaction(
      async (tx) => {
        const totals = await tx.execute<{ sum_bal: string; n: string; sum_post: string }>(sql`
          SELECT
            (SELECT COALESCE(SUM(balance), 0)::text FROM ledger_accounts WHERE world_id = ${worldId}) AS sum_bal,
            (SELECT COUNT(*)::text FROM ledger_accounts WHERE world_id = ${worldId}) AS n,
            (SELECT COALESCE(SUM(p.amount), 0)::text FROM ledger_postings p
               JOIN journal_entries e ON e.id = p.entry_id WHERE e.world_id = ${worldId}) AS sum_post`);
        const mm = await tx.execute<{ id: string; code: string; org_id: string | null; balance: string; computed: string }>(sql`
          SELECT a.id, a.code, a.org_id, a.balance::text AS balance, COALESCE(s.total, 0)::text AS computed
          FROM ledger_accounts a
          LEFT JOIN (SELECT account_id, SUM(amount) AS total FROM ledger_postings GROUP BY account_id) s ON s.account_id = a.id
          WHERE a.world_id = ${worldId} AND a.balance <> COALESCE(s.total, 0)
          ORDER BY a.id`);
        const t = totals.rows[0];
        const sumOfBalances = BigInt(t.sum_bal);
        const sumOfPostings = BigInt(t.sum_post);
        const mismatches = mm.rows.map((r) => ({
          accountId: r.id,
          code: r.code,
          orgId: r.org_id,
          cached: BigInt(r.balance),
          computed: BigInt(r.computed),
        }));
        return {
          ok: sumOfBalances === 0n && sumOfPostings === 0n && mismatches.length === 0,
          worldId,
          sumOfBalances,
          sumOfPostings,
          accounts: Number(t.n),
          mismatches,
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
