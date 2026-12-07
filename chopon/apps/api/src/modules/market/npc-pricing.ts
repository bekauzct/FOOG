/**
 * NPC reference price (ECONOMY.md §7), pure.
 *
 *   npc_price = base × (1 + elasticity × (demand − supply) / max(demand, supply)) × season × quality × (1 + inflation)
 *   clamped to base ± priceBandBp.
 *
 * MVP: season = quality = 1, inflation = 0. Demand/supply are quantities (units of the product):
 *   demand = NPC daily budget / base price + open player buy quantity
 *   supply = sell-order quantity created in the last 3 game days
 * Elasticity comes from config (`npc.elasticityBp`) when present, else DEFAULT_ELASTICITY_BP (see report: config key requested).
 */
import { D, Decimal } from '../../common/money';

export const DEFAULT_ELASTICITY_BP = 5000; // 0.5 — fallback until config gains npc.elasticityBp

export interface NpcPriceInput {
  basePrice: bigint; // tiyin
  demand: Decimal;
  supply: Decimal;
  priceBandBp: number;
  elasticityBp?: number;
  seasonFactor?: Decimal; // default 1
}

export function npcPrice(i: NpcPriceInput): bigint {
  const base = D(i.basePrice.toString());
  const el = D(i.elasticityBp ?? DEFAULT_ELASTICITY_BP).div(10000);
  const maxDS = Decimal.max(i.demand, i.supply);
  const imbalance = maxDS.lte(0) ? D(0) : i.demand.minus(i.supply).div(maxDS); // in [-1, 1]
  let p = base.mul(D(1).plus(el.mul(imbalance))).mul(i.seasonFactor ?? D(1));
  const band = D(i.priceBandBp).div(10000);
  const lo = base.mul(D(1).minus(band));
  const hi = base.mul(D(1).plus(band));
  p = Decimal.min(hi, Decimal.max(lo, p));
  const r = BigInt(p.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toFixed(0));
  return r < 1n ? 1n : r;
}

/** Per-seller cap: at most maxShareBp of the day's NPC volume (quantity) per seller. */
export function sellerCap(dayVolume: Decimal, maxShareBp: number): Decimal {
  return dayVolume.mul(maxShareBp).div(10000).toDecimalPlaces(4, Decimal.ROUND_DOWN);
}
