import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Tx } from '../../common/db/tx';
import { AppError, Errors } from '../../common/errors';
import { emit } from '../../common/events/outbox';
import {
  AccountRef,
  LedgerApi,
  ORG_ACCOUNTS,
  PostEntryInput,
  PostedEntry,
  SYSTEM_ACCOUNTS,
} from './ledger.contract';

const CURRENCY = 'VSOM';

interface ResolvedRef {
  key: string; // `${orgId ?? ''}|${code}`
  orgId: string | null;
  code: string;
  type: string;
  allowNegative: boolean;
}

type LockedAccount = {
  id: string;
  org_id: string | null;
  code: string;
  balance: string;
  allow_negative: boolean;
};

const pgCode = (e: any): string | undefined => e?.code ?? e?.cause?.code;

/** Maps an AccountRef to a validated (orgId, code, type, allowNegative) tuple. */
export function resolveRef(ref: AccountRef): ResolvedRef {
  if ('system' in ref) {
    const def = (SYSTEM_ACCOUNTS as Record<string, { type: string; allowNegative: boolean }>)[ref.system];
    if (!def) throw Errors.validation({ reason: 'unknown_system_account', system: ref.system });
    const code = `system:${ref.system}`;
    return { key: `|${code}`, orgId: null, code, type: def.type, allowNegative: def.allowNegative };
  }
  if (!ref || typeof ref.orgId !== 'string' || !ref.orgId) throw Errors.validation({ reason: 'invalid_account_ref' });
  const def = (ORG_ACCOUNTS as Record<string, { type: string }>)[ref.code];
  if (!def) throw Errors.validation({ reason: 'unknown_account_code', code: ref.code });
  return { key: `${ref.orgId}|${ref.code}`, orgId: ref.orgId, code: ref.code, type: def.type, allowNegative: false };
}

/** Inverse of resolveRef for stored accounts. */
export function refFromAccount(orgId: string | null, code: string): AccountRef {
  if (orgId === null) return { system: code.replace(/^system:/, '') };
  return { orgId, code };
}

@Injectable()
export class LedgerService implements LedgerApi {
  async post(tx: Tx, input: PostEntryInput): Promise<PostedEntry> {
    return this.postInternal(tx, input, null);
  }

  async reverse(tx: Tx, entryId: string, idempotencyKey: string, memo?: string): Promise<PostedEntry> {
    if (!idempotencyKey) throw Errors.validation({ reason: 'idempotency_key_required' });
    const existing = await this.findByKey(tx, idempotencyKey);
    if (existing) return { id: existing, idempotencyKey, replayed: true };

    // Lock the original entry so concurrent reversals serialize (row lock only; the row is never updated).
    const orig = await tx.execute<{ id: string; world_id: string; tx_type: string; reference_type: string | null; reference_id: string | null; game_tick: string | null }>(
      sql`SELECT id, world_id, tx_type, reference_type, reference_id, game_tick FROM journal_entries WHERE id = ${entryId} FOR UPDATE`,
    );
    const entry = orig.rows[0];
    if (!entry) throw Errors.notFound('Tranzaksiya');

    const already = await tx.execute<{ id: string }>(sql`SELECT id FROM journal_entries WHERE reversal_of = ${entryId}`);
    if (already.rows[0]) throw Errors.invalidState({ reason: 'already_reversed', entryId, reversalId: already.rows[0].id });

    const postings = await tx.execute<{ org_id: string | null; code: string; amount: string }>(sql`
      SELECT a.org_id, a.code, p.amount FROM ledger_postings p JOIN ledger_accounts a ON a.id = p.account_id
      WHERE p.entry_id = ${entryId} ORDER BY p.id`);

    return this.postInternal(
      tx,
      {
        worldId: entry.world_id,
        txType: 'reversal',
        idempotencyKey,
        referenceType: entry.reference_type ?? undefined,
        referenceId: entry.reference_id ?? undefined,
        gameTick: entry.game_tick !== null ? BigInt(entry.game_tick) : undefined,
        memo: memo ?? `reversal of ${entryId}`,
        postings: postings.rows.map((p) => ({ account: refFromAccount(p.org_id, p.code), amount: -BigInt(p.amount) })),
      },
      entryId,
    );
  }

  async balance(tx: Tx, worldId: string, account: AccountRef): Promise<bigint> {
    const id = await this.accountId(tx, worldId, account);
    const r = await tx.execute<{ balance: string }>(sql`SELECT balance FROM ledger_accounts WHERE id = ${id}`);
    return BigInt(r.rows[0].balance);
  }

  async accountId(tx: Tx, worldId: string, account: AccountRef): Promise<string> {
    const ref = resolveRef(account);
    const ids = await this.ensureAccounts(tx, worldId, [ref]);
    return ids.get(ref.key)!;
  }

  // ───────────────────────── internals ─────────────────────────

  private validate(input: PostEntryInput) {
    if (!input || typeof input.worldId !== 'string' || !input.worldId) throw Errors.validation({ reason: 'world_id_required' });
    if (!input.txType) throw Errors.validation({ reason: 'tx_type_required' });
    if (!input.idempotencyKey) throw Errors.validation({ reason: 'idempotency_key_required' });
    if (!Array.isArray(input.postings) || input.postings.length < 2) throw Errors.validation({ reason: 'min_two_postings' });
    let sum = 0n;
    for (const p of input.postings) {
      if (typeof p.amount !== 'bigint') throw Errors.validation({ reason: 'amount_must_be_bigint' });
      if (p.amount === 0n) throw Errors.validation({ reason: 'zero_posting' });
      sum += p.amount;
    }
    if (sum !== 0n) throw Errors.validation({ reason: 'unbalanced_entry', sum: sum.toString() });
  }

  private async findByKey(tx: Tx, key: string): Promise<string | null> {
    const r = await tx.execute<{ id: string }>(sql`SELECT id FROM journal_entries WHERE idempotency_key = ${key}`);
    return r.rows[0]?.id ?? null;
  }

  /** Lazily creates accounts (deterministic order to avoid lock cycles) and returns key -> id. */
  private async ensureAccounts(tx: Tx, worldId: string, refs: ResolvedRef[]): Promise<Map<string, string>> {
    const unique = [...new Map(refs.map((r) => [r.key, r])).values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const out = new Map<string, string>();
    const lookup = async (r: ResolvedRef) => {
      const q = await tx.execute<{ id: string }>(sql`
        SELECT id FROM ledger_accounts
        WHERE world_id = ${worldId} AND org_id IS NOT DISTINCT FROM ${r.orgId}::uuid AND code = ${r.code} AND currency = ${CURRENCY}`);
      return q.rows[0]?.id;
    };
    let currencyEnsured = false;
    for (const r of unique) {
      let id = await lookup(r);
      if (!id) {
        if (!currencyEnsured) {
          await tx.execute(sql`INSERT INTO currencies (code, minor_units) VALUES (${CURRENCY}, 2) ON CONFLICT DO NOTHING`);
          currencyEnsured = true;
        }
        if (r.orgId === null) {
          await tx.execute(sql`
            INSERT INTO ledger_accounts (world_id, org_id, code, type, currency, allow_negative)
            SELECT ${worldId}, NULL, ${r.code}, ${r.type}, ${CURRENCY}, ${r.allowNegative}
            WHERE EXISTS (SELECT 1 FROM game_worlds WHERE id = ${worldId})
            ON CONFLICT ON CONSTRAINT ux_ledger_account DO NOTHING`);
        } else {
          // Only creates the account if the org belongs to this world.
          await tx.execute(sql`
            INSERT INTO ledger_accounts (world_id, org_id, code, type, currency, allow_negative)
            SELECT ${worldId}, o.id, ${r.code}, ${r.type}, ${CURRENCY}, false
            FROM organizations o WHERE o.id = ${r.orgId} AND o.world_id = ${worldId}
            ON CONFLICT ON CONSTRAINT ux_ledger_account DO NOTHING`);
        }
        id = await lookup(r);
        if (!id) throw Errors.validation({ reason: 'account_owner_not_found', orgId: r.orgId, code: r.code, worldId });
      }
      out.set(r.key, id);
    }
    return out;
  }

  private async postInternal(tx: Tx, input: PostEntryInput, reversalOf: string | null): Promise<PostedEntry> {
    this.validate(input);
    const key = input.idempotencyKey;

    const existing = await this.findByKey(tx, key);
    if (existing) return { id: existing, idempotencyKey: key, replayed: true };

    const refs = input.postings.map((p) => resolveRef(p.account));

    // Savepoint: if anything fails (insufficient funds, race), nothing of this entry survives in the caller's tx.
    return tx.transaction(async (sp) => {
      const ids = await this.ensureAccounts(sp as Tx, input.worldId, refs);

      let entryId: string | undefined;
      try {
        const ins = await sp.execute<{ id: string }>(sql`
          INSERT INTO journal_entries (world_id, tx_type, reference_type, reference_id, idempotency_key, game_tick, status, memo, reversal_of)
          VALUES (${input.worldId}, ${input.txType}, ${input.referenceType ?? null}, ${input.referenceId ?? null}::uuid, ${key},
                  ${input.gameTick ?? null}::bigint, 'posted', ${input.memo ?? null}, ${reversalOf}::uuid)
          ON CONFLICT (idempotency_key) DO NOTHING
          RETURNING id`);
        entryId = ins.rows[0]?.id;
      } catch (e) {
        if (pgCode(e) === '23505' && reversalOf) throw Errors.invalidState({ reason: 'already_reversed', entryId: reversalOf });
        throw e;
      }
      if (!entryId) {
        // Concurrent post with the same key committed first.
        const id = await this.findByKey(sp as Tx, key);
        if (!id) throw new AppError('conflict', 409, 'Takroriy yozuv');
        return { id, idempotencyKey: key, replayed: true };
      }

      // Lock all affected accounts in id order (deadlock-free across concurrent posts).
      const accountIds = [...new Set(ids.values())].sort();
      const locked = await sp.execute<LockedAccount>(sql`
        SELECT id, org_id, code, balance, allow_negative FROM ledger_accounts
        WHERE id IN (${sql.join(accountIds.map((i) => sql`${i}::uuid`), sql`, `)})
        ORDER BY id FOR UPDATE`);
      const byId = new Map(locked.rows.map((r) => [r.id, r]));

      const delta = new Map<string, bigint>();
      input.postings.forEach((p, i) => {
        const id = ids.get(refs[i].key)!;
        delta.set(id, (delta.get(id) ?? 0n) + p.amount);
      });

      for (const id of accountIds) {
        const acc = byId.get(id)!;
        const d = delta.get(id) ?? 0n;
        const next = BigInt(acc.balance) + d;
        if (!acc.allow_negative && next < 0n) {
          throw Errors.insufficientFunds({
            account: acc.code,
            orgId: acc.org_id,
            balance: acc.balance,
            required: (-d).toString(),
          });
        }
      }

      await sp.execute(sql`
        INSERT INTO ledger_postings (entry_id, account_id, amount, currency) VALUES
        ${sql.join(
          input.postings.map((p, i) => sql`(${entryId}, ${ids.get(refs[i].key)!}, ${p.amount}::bigint, ${CURRENCY})`),
          sql`, `,
        )}`);

      for (const id of accountIds) {
        const d = delta.get(id) ?? 0n;
        if (d === 0n) continue;
        await sp.execute(sql`
          UPDATE ledger_accounts SET balance = balance + ${d}::bigint, version = version + 1, updated_at = now()
          WHERE id = ${id}`);
      }

      const orgIds = [...new Set(locked.rows.map((r) => r.org_id).filter((x): x is string => !!x))];
      await emit(sp as Tx, {
        type: 'PaymentCompleted',
        aggregate: 'journal_entry',
        aggregateId: entryId,
        orgId: orgIds.length === 1 ? orgIds[0] : null,
        worldId: input.worldId,
        gameTick: input.gameTick ?? null,
        payload: {
          entryId,
          txType: input.txType,
          referenceType: input.referenceType ?? null,
          referenceId: input.referenceId ?? null,
          reversalOf,
          orgIds,
          postings: input.postings.map((p, i) => ({
            accountId: ids.get(refs[i].key)!,
            orgId: refs[i].orgId,
            code: refs[i].code,
            amount: p.amount,
          })),
        },
      });

      return { id: entryId, idempotencyKey: key, replayed: false };
    });
  }
}
