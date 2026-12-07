import Decimal from 'decimal.js';

/** Quantities use decimal.js (DB numeric(20,4) comes back as string). Never JS number for persisted math. */
export { Decimal };
export type Qty = Decimal;
Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

/** 1 VSOM = 100 tiyin. All persisted money is bigint tiyin. */
export const TIYIN_PER_VSOM = 100n;
export const vsom = (n: number | bigint | string): bigint => {
  // supports fractional VSOM strings like "2.5" -> 250n
  const d = new Decimal(n.toString()).mul(100);
  if (!d.isInteger()) throw new Error(`vsom(${n}) has sub-tiyin precision`);
  return BigInt(d.toFixed(0));
};
export const moneyStr = (t: bigint): string => t.toString();

export const D = (v: Decimal.Value): Decimal => new Decimal(v);
/** Decimal -> DB numeric string with 4 dp */
export const qstr = (d: Decimal): string => d.toFixed(4);

/** price (tiyin/unit, bigint) × quantity (Decimal) -> tiyin, rounded half-up. */
export function mulPrice(priceTiyin: bigint, qty: Decimal): bigint {
  return BigInt(new Decimal(priceTiyin.toString()).mul(qty).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0));
}

/** basis points of an amount, rounded half-up. bp=200 => 2% */
export function bpOf(amount: bigint, bp: number): bigint {
  return (amount * BigInt(bp) + 5000n) / 10000n;
}

/** total × part / whole, rounded down. */
export function proRata(total: bigint, part: Decimal, whole: Decimal): bigint {
  if (whole.isZero()) return 0n;
  return BigInt(new Decimal(total.toString()).mul(part).div(whole).toDecimalPlaces(0, Decimal.ROUND_DOWN).toFixed(0));
}
