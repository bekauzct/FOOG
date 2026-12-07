import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeTestPool, resetDb } from '../../../test/helpers/db';
import { DbService } from '../../common/db/db.service';
import { AppError } from '../../common/errors';
import { LedgerService } from './ledger.service';
import { ReconciliationService } from './reconciliation.service';
import { createWorldWithOrgs, makeDbService } from './ledger.test-helpers';

let dbs: DbService;
const ledger = new LedgerService();
let recon: ReconciliationService;
let worldId: string;
let A: string;
let B: string;

const mint = (orgId: string, amount: bigint, key: string) =>
  dbs.tx((tx) =>
    ledger.post(tx, {
      worldId,
      txType: 'mint',
      idempotencyKey: key,
      postings: [
        { account: { system: 'mint' }, amount: -amount },
        { account: { orgId, code: 'cash' }, amount },
      ],
    }),
  );

const transfer = (from: string, to: string, amount: bigint, key: string) =>
  dbs.tx((tx) =>
    ledger.post(tx, {
      worldId,
      txType: 'transfer',
      idempotencyKey: key,
      postings: [
        { account: { orgId: from, code: 'cash' }, amount: -amount },
        { account: { orgId: to, code: 'cash' }, amount },
      ],
    }),
  );

const bal = (orgId: string) => dbs.tx((tx) => ledger.balance(tx, worldId, { orgId, code: 'cash' }));

async function expectAppError(p: Promise<unknown>, code: string) {
  const e = await p.then(
    () => null,
    (err) => err,
  );
  expect(e).toBeInstanceOf(AppError);
  expect((e as AppError).code).toBe(code);
  return e as AppError;
}

beforeAll(() => {
  dbs = makeDbService(40);
  recon = new ReconciliationService(dbs);
});
afterAll(async () => {
  await dbs.pool.end();
  await closeTestPool();
});
beforeEach(async () => {
  await resetDb();
  ({ worldId, orgIds: [A, B] } = await createWorldWithOrgs(dbs, 2));
});

describe('LedgerService.post', () => {
  it('mints, transfers and keeps balances + outbox consistent', async () => {
    const m = await mint(A, 1000n, 'mint-1');
    expect(m.replayed).toBe(false);
    await transfer(A, B, 300n, 't-1');
    expect(await bal(A)).toBe(700n);
    expect(await bal(B)).toBe(300n);
    expect(await dbs.tx((tx) => ledger.balance(tx, worldId, { system: 'mint' }))).toBe(-1000n);

    const ev = await dbs.pool.query(`SELECT event_type, payload FROM outbox_events ORDER BY created_at`);
    expect(ev.rows.map((r) => r.event_type)).toEqual(['PaymentCompleted', 'PaymentCompleted']);
    expect(ev.rows[1].payload.postings[0].amount).toBe('-300');

    const again = await mint(A, 1000n, 'mint-1');
    expect(again).toEqual({ id: m.id, idempotencyKey: 'mint-1', replayed: true });
    expect(await bal(A)).toBe(700n);
  });

  it('rejects invalid input', async () => {
    const base = { worldId, txType: 'x' };
    await expectAppError(
      dbs.tx((tx) => ledger.post(tx, { ...base, idempotencyKey: 'u1', postings: [{ account: { system: 'mint' }, amount: -5n }, { account: { orgId: A, code: 'cash' }, amount: 4n }] })),
      'validation_failed',
    );
    await expectAppError(dbs.tx((tx) => ledger.post(tx, { ...base, idempotencyKey: 'u2', postings: [{ account: { orgId: A, code: 'cash' }, amount: 0n }, { account: { system: 'mint' }, amount: 0n }] })), 'validation_failed');
    await expectAppError(dbs.tx((tx) => ledger.post(tx, { ...base, idempotencyKey: 'u3', postings: [{ account: { orgId: A, code: 'cash' }, amount: 1n }] })), 'validation_failed');
    await expectAppError(
      dbs.tx((tx) => ledger.post(tx, { ...base, idempotencyKey: 'u4', postings: [{ account: { system: 'mint' }, amount: -5n }, { account: { orgId: A, code: 'bogus' }, amount: 5n }] })),
      'validation_failed',
    );
    await expectAppError(
      dbs.tx((tx) => ledger.post(tx, { ...base, idempotencyKey: 'u5', postings: [{ account: { system: 'nope' }, amount: -5n }, { account: { orgId: A, code: 'cash' }, amount: 5n }] })),
      'validation_failed',
    );
    const n = await dbs.pool.query(`SELECT COUNT(*)::int AS n FROM journal_entries`);
    expect(n.rows[0].n).toBe(0);
  });

  it('throws insufficient_funds and leaves nothing behind (savepoint), caller tx may continue', async () => {
    await mint(A, 100n, 'm');
    const e = await expectAppError(transfer(A, B, 101n, 'too-much'), 'insufficient_funds');
    expect(e.details).toMatchObject({ account: 'cash', orgId: A, balance: '100', required: '101' });

    // Caller catches and continues in the same tx: partial entry must not survive.
    await dbs.tx(async (tx) => {
      await ledger.post(tx, { worldId, txType: 't', idempotencyKey: 'x', postings: [{ account: { orgId: A, code: 'cash' }, amount: -500n }, { account: { orgId: B, code: 'cash' }, amount: 500n }] }).catch(() => null);
      await ledger.post(tx, { worldId, txType: 't', idempotencyKey: 'y', postings: [{ account: { orgId: A, code: 'cash' }, amount: -50n }, { account: { orgId: B, code: 'cash' }, amount: 50n }] });
    });
    const keys = await dbs.pool.query(`SELECT idempotency_key FROM journal_entries ORDER BY idempotency_key`);
    expect(keys.rows.map((r) => r.idempotency_key)).toEqual(['m', 'y']);
    expect(await bal(A)).toBe(50n);
  });

  it('system sink accounts cannot go negative; mint can', async () => {
    await expectAppError(
      dbs.tx((tx) => ledger.post(tx, { worldId, txType: 'x', idempotencyKey: 'neg', postings: [{ account: { system: 'fees' }, amount: -1n }, { account: { orgId: A, code: 'cash' }, amount: 1n }] })),
      'insufficient_funds',
    );
  });

  it('rejects an org from another world', async () => {
    const other = await createWorldWithOrgs(dbs, 1, 'other');
    await expectAppError(
      dbs.tx((tx) => ledger.post(tx, { worldId, txType: 'x', idempotencyKey: 'w', postings: [{ account: { system: 'mint' }, amount: -1n }, { account: { orgId: other.orgIds[0], code: 'cash' }, amount: 1n }] })),
      'validation_failed',
    );
  });
});

describe('DB guarantees', () => {
  it('deferred trigger rejects an unbalanced entry at COMMIT', async () => {
    await mint(A, 10n, 'm');
    const acc = await dbs.pool.query(`SELECT id FROM ledger_accounts WHERE org_id = $1`, [A]);
    const mintAcc = await dbs.pool.query(`SELECT id FROM ledger_accounts WHERE code = 'system:mint'`);
    const c = await dbs.pool.connect();
    try {
      await c.query('BEGIN');
      const e = await c.query(`INSERT INTO journal_entries (world_id, tx_type, idempotency_key) VALUES ($1, 'raw', 'raw-1') RETURNING id`, [worldId]);
      await c.query(`INSERT INTO ledger_postings (entry_id, account_id, amount) VALUES ($1, $2, 100), ($1, $3, -50)`, [e.rows[0].id, acc.rows[0].id, mintAcc.rows[0].id]);
      await expect(c.query('COMMIT')).rejects.toThrow(/unbalanced journal entry/);
    } finally {
      await c.query('ROLLBACK').catch(() => null);
      c.release();
    }
    const n = await dbs.pool.query(`SELECT COUNT(*)::int AS n FROM journal_entries WHERE idempotency_key = 'raw-1'`);
    expect(n.rows[0].n).toBe(0);
  });

  it('ledger_postings and journal_entries are immutable', async () => {
    await mint(A, 10n, 'm');
    await expect(dbs.pool.query(`UPDATE ledger_postings SET amount = amount * 2`)).rejects.toThrow(/append-only/);
    await expect(dbs.pool.query(`DELETE FROM ledger_postings`)).rejects.toThrow(/append-only/);
    await expect(dbs.pool.query(`UPDATE journal_entries SET memo = 'x'`)).rejects.toThrow(/append-only/);
    await expect(dbs.pool.query(`DELETE FROM journal_entries`)).rejects.toThrow(/append-only/);
  });
});

describe('concurrency', () => {
  it('100 concurrent posts with the same idempotency key -> exactly 1 entry', async () => {
    const results = await Promise.all(Array.from({ length: 100 }, () => mint(A, 500n, 'same-key')));
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(new Set(results.map((r) => r.id)).size).toBe(1);
    const n = await dbs.pool.query(`SELECT COUNT(*)::int AS n FROM journal_entries`);
    expect(n.rows[0].n).toBe(1);
    expect(await bal(A)).toBe(500n);
  });

  it('200 concurrent debits of 10 from 1000 -> exactly 100 succeed, balance 0', async () => {
    await mint(A, 1000n, 'seed');
    const settled = await Promise.allSettled(
      Array.from({ length: 200 }, (_, i) =>
        dbs.tx((tx) =>
          ledger.post(tx, {
            worldId,
            txType: 'fee',
            idempotencyKey: `debit-${i}`,
            postings: [
              { account: { orgId: A, code: 'cash' }, amount: -10n },
              { account: { system: 'npc_sink' }, amount: 10n },
            ],
          }),
        ),
      ),
    );
    const ok = settled.filter((s) => s.status === 'fulfilled');
    const failed = settled.filter((s): s is PromiseRejectedResult => s.status === 'rejected');
    expect(ok).toHaveLength(100);
    expect(failed).toHaveLength(100);
    for (const f of failed) expect((f.reason as AppError).code).toBe('insufficient_funds');
    expect(await bal(A)).toBe(0n);
    const r = await recon.reconcile(worldId);
    expect(r.ok).toBe(true);
  });
});

describe('reverse', () => {
  it('reverses once, rejects the second reversal, never mutates the original', async () => {
    await mint(A, 1000n, 'm');
    const t = await transfer(A, B, 400n, 't');
    const r1 = await dbs.tx((tx) => ledger.reverse(tx, t.id, 'rev-1', 'oops'));
    expect(r1.replayed).toBe(false);
    expect(await bal(A)).toBe(1000n);
    expect(await bal(B)).toBe(0n);

    const row = await dbs.pool.query(`SELECT tx_type, reversal_of FROM journal_entries WHERE id = $1`, [r1.id]);
    expect(row.rows[0]).toEqual({ tx_type: 'reversal', reversal_of: t.id });
    const orig = await dbs.pool.query(`SELECT amount FROM ledger_postings WHERE entry_id = $1 ORDER BY amount`, [t.id]);
    expect(orig.rows.map((x) => x.amount)).toEqual(['-400', '400']);

    // Same key replays; a different key is an invalid state transition.
    expect((await dbs.tx((tx) => ledger.reverse(tx, t.id, 'rev-1'))).replayed).toBe(true);
    await expectAppError(dbs.tx((tx) => ledger.reverse(tx, t.id, 'rev-2')), 'invalid_state_transition');
    await expectAppError(dbs.tx((tx) => ledger.reverse(tx, '00000000-0000-0000-0000-000000000000', 'rev-3')), 'not_found');
  });

  it('concurrent reversals: exactly one wins', async () => {
    await mint(A, 1000n, 'm');
    const t = await transfer(A, B, 400n, 't');
    const s = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => dbs.tx((tx) => ledger.reverse(tx, t.id, `rev-${i}`))));
    expect(s.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(await bal(B)).toBe(0n);
  });
});

describe('ReconciliationService', () => {
  it('ok after a random workload; detects a corrupted cached balance', async () => {
    const { orgIds } = { orgIds: [A, B] };
    await mint(A, 5000n, 'm1');
    await mint(B, 5000n, 'm2');
    let seed = 42;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const ops: Promise<unknown>[] = [];
    for (let i = 0; i < 60; i++) {
      const from = orgIds[Math.floor(rnd() * 2)];
      const to = from === A ? B : A;
      const amt = BigInt(1 + Math.floor(rnd() * 400));
      const kind = rnd();
      if (kind < 0.6) ops.push(transfer(from, to, amt, `t${i}`).catch(() => null));
      else if (kind < 0.8)
        ops.push(
          dbs.tx((tx) => ledger.post(tx, { worldId, txType: 'fee', idempotencyKey: `f${i}`, postings: [{ account: { orgId: from, code: 'cash' }, amount: -amt }, { account: { system: 'fees' }, amount: amt }] })).catch(() => null),
        );
      else ops.push(mint(from, amt, `mm${i}`));
    }
    await Promise.all(ops);
    const ok = await recon.reconcile(worldId);
    expect(ok.ok).toBe(true);
    expect(ok.sumOfBalances).toBe(0n);
    expect(ok.mismatches).toEqual([]);

    const acc = await dbs.pool.query(`SELECT id, balance FROM ledger_accounts WHERE org_id = $1 AND code = 'cash'`, [A]);
    await dbs.pool.query(`UPDATE ledger_accounts SET balance = balance + 7 WHERE id = $1`, [acc.rows[0].id]);
    const bad = await recon.reconcile(worldId);
    expect(bad.ok).toBe(false);
    expect(bad.sumOfBalances).toBe(7n);
    expect(bad.mismatches).toEqual([
      expect.objectContaining({ accountId: acc.rows[0].id, cached: BigInt(acc.rows[0].balance) + 7n, computed: BigInt(acc.rows[0].balance) }),
    ]);
  });
});
