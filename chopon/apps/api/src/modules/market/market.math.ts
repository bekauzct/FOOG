/**
 * Pure market math (no DB). Money = bigint tiyin, quantities = Decimal.
 * Unit-tested in market.math.spec.ts.
 */
import { bpOf, D, Decimal, mulPrice } from '../../common/money';

export type Side = 'buy' | 'sell';

export interface PriceBand {
  reference: bigint;
  low: bigint; // inclusive
  high: bigint; // inclusive
}

/** ±bandBp around reference. low rounded up, high rounded down so both bounds stay inside the corridor. */
export function priceBand(reference: bigint, bandBp: number): PriceBand {
  const bp = BigInt(bandBp);
  const lowNum = reference * (10000n - bp);
  const low = (lowNum + 9999n) / 10000n; // ceil
  const high = (reference * (10000n + bp)) / 10000n; // floor
  return { reference, low: low < 1n ? 1n : low, high };
}

export function inBand(price: bigint, band: PriceBand): boolean {
  return price >= band.low && price <= band.high;
}

/** VWAP = Σamount / Σqty, rounded half-up to tiyin. null if no volume. */
export function vwap(trades: { amount: bigint; quantity: Decimal }[]): bigint | null {
  let amt = 0n;
  let q = D(0);
  for (const t of trades) {
    amt += t.amount;
    q = q.plus(t.quantity);
  }
  if (q.lte(0)) return null;
  return BigInt(D(amt.toString()).div(q).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0));
}

/** Does a resting order at `restingPrice` cross an incoming order with `limit` (null = market, capped by `cap`)? */
export function crosses(incomingSide: Side, limit: bigint, restingPrice: bigint): boolean {
  return incomingSide === 'buy' ? restingPrice <= limit : restingPrice >= limit;
}

/** Escrow unit price for a buy order: limit price, or band high for market buys. */
export function escrowUnitPrice(type: 'limit' | 'market', limitPrice: bigint | null, band: PriceBand): bigint {
  return type === 'limit' ? (limitPrice as bigint) : band.high;
}

export interface FillEconomics {
  amount: bigint; // price × qty
  fee: bigint; // bpOf(amount, feeBp)
  sellerNet: bigint; // amount − fee
}

export function fillEconomics(price: bigint, qty: Decimal, feeBp: number): FillEconomics {
  const amount = mulPrice(price, qty);
  const fee = bpOf(amount, feeBp);
  return { amount, fee, sellerNet: amount - fee };
}

/**
 * After a buy order fills `fillQty` at `amount`, how much escrow must stay on the order for the open remainder
 * and how much is refunded to cash. Escrow held for an order always equals mulPrice(unitPrice, remaining)
 * except for ±1 tiyin rounding; we never refund below what the remainder needs and never go negative.
 */
export function escrowAfterFill(
  escrowHeld: bigint,
  unitPrice: bigint,
  remainingAfter: Decimal,
  amount: bigint,
): { newEscrow: bigint; refund: bigint } {
  const available = escrowHeld - amount;
  if (available < 0n) throw new Error(`escrow underflow: held=${escrowHeld} amount=${amount}`);
  const need = mulPrice(unitPrice, remainingAfter);
  if (available <= need) return { newEscrow: available, refund: 0n };
  return { newEscrow: need, refund: available - need };
}

export interface RestingOrder {
  id: string;
  orgId: string;
  limitPrice: bigint;
  remaining: Decimal;
  minQuality: number;
  createdAt: Date;
}

export interface PlannedFill {
  restingId: string;
  quantity: Decimal;
  price: bigint;
}

/** Sort resting orders by price-time priority for an incoming order of `incomingSide`. */
export function sortBook<T extends RestingOrder>(incomingSide: Side, resting: T[]): T[] {
  return [...resting].sort((a, b) => {
    if (a.limitPrice !== b.limitPrice) {
      const asc = a.limitPrice < b.limitPrice ? -1 : 1;
      return incomingSide === 'buy' ? asc : -asc; // buyer takes cheapest sells; seller hits highest bids
    }
    const t = a.createdAt.getTime() - b.createdAt.getTime();
    if (t !== 0) return t;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/**
 * Pure matching plan: price-time priority, trade price = resting price, self-trade skipped,
 * quality: a sell order matches a buy only if sell.minQuality >= buy.minQuality.
 */
export function planMatches(
  incoming: { side: Side; orgId: string; limit: bigint; quantity: Decimal; minQuality: number },
  resting: RestingOrder[],
): PlannedFill[] {
  const fills: PlannedFill[] = [];
  let remaining = incoming.quantity;
  for (const r of sortBook(incoming.side, resting)) {
    if (remaining.lte(0)) break;
    if (r.orgId === incoming.orgId) continue; // self-trade prevention
    if (!crosses(incoming.side, incoming.limit, r.limitPrice)) break; // sorted → nothing better follows
    if (!qualityOk(incoming.side, incoming.minQuality, r.minQuality)) continue;
    if (r.remaining.lte(0)) continue;
    const q = Decimal.min(remaining, r.remaining);
    fills.push({ restingId: r.id, quantity: q, price: r.limitPrice });
    remaining = remaining.minus(q);
  }
  return fills;
}

export function qualityOk(incomingSide: Side, incomingMinQ: number, restingMinQ: number): boolean {
  return incomingSide === 'buy' ? restingMinQ >= incomingMinQ : incomingMinQ >= restingMinQ;
}

/** Remaining open quantity of an order. */
export const remainingOf = (quantity: Decimal.Value, filled: Decimal.Value): Decimal => D(quantity).minus(D(filled));

export function orderStatusAfter(quantity: Decimal, filled: Decimal): 'open' | 'partially_filled' | 'filled' {
  if (filled.gte(quantity)) return 'filled';
  if (filled.gt(0)) return 'partially_filled';
  return 'open';
}
