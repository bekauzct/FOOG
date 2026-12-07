/**
 * LEDGER CONTRACT — shared by all modules. Owner: ledger module.
 * Do not change signatures without updating every caller.
 *
 * All amounts are bigint tiyin (1 VSOM = 100n tiyin).
 * Postings: positive = debit, negative = credit. Sum per entry MUST be 0n.
 */
import type { Tx } from '../../common/db/tx';

export type AccountRef =
  | { orgId: string; code: string } // org account, e.g. { orgId, code: 'cash' }
  | { system: string }; // system account, e.g. { system: 'mint' } -> code 'system:mint'

export interface PostingInput {
  account: AccountRef;
  amount: bigint; // + debit / - credit
}

export interface PostEntryInput {
  worldId: string;
  txType: string;
  idempotencyKey: string; // globally unique; same key => returns existing entry, no double post
  postings: PostingInput[];
  referenceType?: string;
  referenceId?: string;
  gameTick?: bigint;
  memo?: string;
}

export interface PostedEntry {
  id: string;
  idempotencyKey: string;
  replayed: boolean; // true when the key already existed
}

/** Standard org account codes created lazily on first use. */
export const ORG_ACCOUNTS = {
  cash: { type: 'asset' },
  escrow: { type: 'liability' }, // money held for open buy orders
  'revenue:sales': { type: 'revenue' },
  'expense:purchases': { type: 'expense' },
  'expense:feed': { type: 'expense' },
  'expense:service': { type: 'expense' },
  'expense:fees': { type: 'expense' },
  'expense:logistics': { type: 'expense' },
  'revenue:service': { type: 'revenue' },
  'revenue:logistics': { type: 'revenue' },
} as const;

/** System accounts (orgId NULL). Only these may go negative. */
export const SYSTEM_ACCOUNTS = {
  mint: { type: 'equity', allowNegative: true }, // money creation source
  fees: { type: 'revenue', allowNegative: false }, // market fees collected (sink)
  npc_sink: { type: 'revenue', allowNegative: false }, // money leaving economy to NPC services
  npc_budget: { type: 'equity', allowNegative: true }, // NPC buyers' spending source
} as const;

export interface LedgerApi {
  /**
   * Atomically posts a balanced entry inside the given transaction.
   * - validates sum == 0, at least 2 postings
   * - locks affected accounts (SELECT ... FOR UPDATE, deterministic id order to avoid deadlocks)
   * - updates cached balances; throws AppError('insufficient_funds', 409) if a non-negative account would go < 0
   * - idempotent by idempotencyKey
   */
  post(tx: Tx, input: PostEntryInput): Promise<PostedEntry>;

  /** Creates a reversal entry (negated postings). Never mutates the original. */
  reverse(tx: Tx, entryId: string, idempotencyKey: string, memo?: string): Promise<PostedEntry>;

  /** Returns cached balance (tiyin) — creates account lazily with 0. */
  balance(tx: Tx, worldId: string, account: AccountRef): Promise<bigint>;

  /** Resolves (and lazily creates) the account id. */
  accountId(tx: Tx, worldId: string, account: AccountRef): Promise<string>;
}

export const LEDGER_API = Symbol('LEDGER_API');
