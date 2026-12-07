import { Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { CurrentOrg, OrgContext, RequirePermission } from '../../common/auth/auth.contract';
import { DbService } from '../../common/db/db.service';
import { Errors } from '../../common/errors';
import { AuthGuard, OrgGuard } from '../identity/guards';
import { ORG_ACCOUNTS } from './ledger.contract';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

type EntryRow = {
  id: string;
  tx_type: string;
  reference_type: string | null;
  reference_id: string | null;
  game_tick: string | null;
  status: string;
  memo: string | null;
  reversal_of: string | null;
  created_at: string; // ISO
  cursor_ts: string; // full-precision timestamptz text
};

function encodeCursor(ts: string, id: string): string {
  return Buffer.from(JSON.stringify({ t: ts, id })).toString('base64url');
}

function decodeCursor(c: string): { t: string; id: string } {
  try {
    const v = JSON.parse(Buffer.from(c, 'base64url').toString('utf8'));
    if (typeof v?.t !== 'string' || !UUID_RE.test(v?.id) || Number.isNaN(Date.parse(v.t))) throw new Error();
    return v;
  } catch {
    throw Errors.validation({ field: 'cursor' });
  }
}

@Controller()
@UseGuards(AuthGuard, OrgGuard)
export class LedgerController {
  constructor(private readonly dbService: DbService) {}

  /** GET /wallets — the org's ledger account balances (money as string tiyin). */
  @Get('wallets')
  @RequirePermission('ledger:read')
  async wallets(@CurrentOrg() org: OrgContext) {
    const r = await this.dbService.db.execute<{ id: string; code: string; type: string; currency: string; balance: string }>(sql`
      SELECT id, code, type, currency, balance::text AS balance FROM ledger_accounts
      WHERE world_id = ${org.worldId} AND org_id = ${org.orgId} ORDER BY code`);
    const accounts: { accountId: string | null; code: string; type: string; currency: string; balance: string }[] = r.rows.map((a) => ({
      accountId: a.id, code: a.code, type: a.type, currency: a.currency, balance: a.balance }));
    if (!accounts.some((a) => a.code === 'cash')) {
      accounts.unshift({ accountId: null, code: 'cash', type: ORG_ACCOUNTS.cash.type, currency: 'VSOM', balance: '0' });
    }
    const cash = accounts.find((a) => a.code === 'cash')!;
    return { data: { orgId: org.orgId, currency: 'VSOM', cash: cash.balance, accounts } };
  }

  /** GET /transactions?cursor&limit&type — journal entries touching the org's accounts, newest first. */
  @Get('transactions')
  @RequirePermission('ledger:read')
  async list(
    @CurrentOrg() org: OrgContext,
    @Query('cursor') cursor?: string,
    @Query('limit') limitRaw?: string,
    @Query('type') type?: string,
  ) {
    let limit = DEFAULT_LIMIT;
    if (limitRaw !== undefined) {
      if (!/^\d+$/.test(limitRaw)) throw Errors.validation({ field: 'limit' });
      limit = Math.min(Math.max(parseInt(limitRaw, 10), 1), MAX_LIMIT);
    }
    const c = cursor ? decodeCursor(cursor) : null;
    const rows = await this.dbService.db.execute<EntryRow>(sql`
      SELECT e.id, e.tx_type, e.reference_type, e.reference_id, e.game_tick, e.status, e.memo, e.reversal_of,
             to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
             e.created_at::text AS cursor_ts
      FROM journal_entries e
      WHERE e.world_id = ${org.worldId}
        AND EXISTS (SELECT 1 FROM ledger_postings p JOIN ledger_accounts a ON a.id = p.account_id
                    WHERE p.entry_id = e.id AND a.org_id = ${org.orgId})
        ${type ? sql`AND e.tx_type = ${type}` : sql``}
        ${c ? sql`AND (e.created_at, e.id) < (${c.t}::timestamptz, ${c.id}::uuid)` : sql``}
      ORDER BY e.created_at DESC, e.id DESC
      LIMIT ${limit + 1}`);
    const page = rows.rows.slice(0, limit);
    const hasMore = rows.rows.length > limit;
    const data = await this.withPostings(org, page);
    const last = page[page.length - 1];
    return { data, page: { nextCursor: hasMore && last ? encodeCursor(last.cursor_ts, last.id) : null, limit } };
  }

  /** GET /transactions/:id — 404 unless the entry touches one of the org's accounts. */
  @Get('transactions/:id')
  @RequirePermission('ledger:read')
  async one(@CurrentOrg() org: OrgContext, @Param('id') id: string) {
    if (!UUID_RE.test(id)) throw Errors.notFound('Tranzaksiya');
    const rows = await this.dbService.db.execute<EntryRow>(sql`
      SELECT e.id, e.tx_type, e.reference_type, e.reference_id, e.game_tick, e.status, e.memo, e.reversal_of,
             to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS created_at,
             e.created_at::text AS cursor_ts
      FROM journal_entries e
      WHERE e.id = ${id} AND e.world_id = ${org.worldId}
        AND EXISTS (SELECT 1 FROM ledger_postings p JOIN ledger_accounts a ON a.id = p.account_id
                    WHERE p.entry_id = e.id AND a.org_id = ${org.orgId})`);
    if (!rows.rows[0]) throw Errors.notFound('Tranzaksiya');
    const [data] = await this.withPostings(org, rows.rows);
    return { data };
  }

  /** Attaches only the org's own postings (counterparty accounts are not exposed). */
  private async withPostings(org: OrgContext, entries: EntryRow[]) {
    if (!entries.length) return [];
    const ps = await this.dbService.db.execute<{ id: string; entry_id: string; account_id: string; code: string; amount: string; currency: string }>(sql`
      SELECT p.id, p.entry_id, p.account_id, a.code, p.amount::text AS amount, p.currency
      FROM ledger_postings p JOIN ledger_accounts a ON a.id = p.account_id
      WHERE p.entry_id IN (${sql.join(entries.map((e) => sql`${e.id}::uuid`), sql`, `)}) AND a.org_id = ${org.orgId}
      ORDER BY p.id`);
    const byEntry = new Map<string, typeof ps.rows>();
    for (const p of ps.rows) byEntry.set(p.entry_id, [...(byEntry.get(p.entry_id) ?? []), p]);
    return entries.map((e) => {
      const postings = (byEntry.get(e.id) ?? []).map((p) => ({ accountId: p.account_id, code: p.code, amount: p.amount, currency: p.currency }));
      return {
        id: e.id,
        txType: e.tx_type,
        referenceType: e.reference_type,
        referenceId: e.reference_id,
        gameTick: e.game_tick,
        status: e.status,
        memo: e.memo,
        reversalOf: e.reversal_of,
        createdAt: e.created_at,
        netAmount: postings.reduce((s, p) => s + BigInt(p.amount), 0n).toString(),
        postings,
      };
    });
  }
}
