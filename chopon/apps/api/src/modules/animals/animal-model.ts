/**
 * Pure animal model (ECONOMY.md §5). No I/O — unit tested in animal-model.spec.ts.
 *
 * State is in basis points 0..10000. A "day" is evaluated once at day end from the feed/water actually given
 * vs. the amount needed during the ticks the batch was alive that day.
 *
 *   hunger += shortfall_feed × 2500 bp; recovers 2500 bp on a fully fed day
 *   thirst += shortfall_water × 5000 bp; recovers 5000 bp on a fully watered day
 *   stress  decays by STRESS_DECAY_BP per day (raised externally: unpaid service fee, utility outage)
 *   health -= (hunger + thirst) / 10000 × HEALTH_PENALTY_BP; +HEALTH_RECOVERY_BP when fully fed & watered
 *   productivity = age_curve × (1-hunger)^1.5 × (1-thirst)^2 × (1-stress/20000) × health × fedRatio × wateredRatio
 *
 * fedRatio/wateredRatio enforce "product only from consumed feed and water": no feed today → productivity 0.
 * Full starvation: health 9500, 8500, 7000, 5000, 3000, 1000, 0 → dead on day 7.
 */
import { D, Decimal } from '../../common/money';

export const BP = 10000;
export const HUNGER_PER_DAY_BP = 2500;
export const THIRST_PER_DAY_BP = 5000;
export const HEALTH_PENALTY_BP = 2000;
export const HEALTH_RECOVERY_BP = 500;
export const STRESS_DECAY_BP = 500;
/** Stress added when the daily service fee could not be paid. */
export const STRESS_UNPAID_FEE_BP = 1000;
/** Stress added on a utility interruption day. */
export const STRESS_UTILITY_OUTAGE_BP = 1000;
/** Productive life after decline starts, when config has no explicit end (ECONOMY §5.1: 300 → 400). */
export const DEFAULT_DECLINE_SPAN_DAYS = 100;

export interface AnimalState {
  healthBp: number;
  hungerBp: number;
  thirstBp: number;
  stressBp: number;
}

export interface DayInput {
  feedNeeded: Decimal;
  feedGiven: Decimal;
  waterNeeded: Decimal;
  waterGiven: Decimal;
  ageDays: number;
  productiveFromDay: number;
  declineFromDay: number;
  productiveUntilDay?: number;
  extraStressBp?: number; // e.g. utility outage today
  seasonFactor?: Decimal; // default 1
}

export interface DayResult extends AnimalState {
  productivityBp: number;
  dead: boolean;
  fedRatio: Decimal;
  wateredRatio: Decimal;
}

const clampBp = (v: number) => Math.max(0, Math.min(BP, Math.round(v)));

/** given / needed clamped to [0,1]; needed 0 → 1 (nothing was needed). */
export function ratio(given: Decimal, needed: Decimal): Decimal {
  if (needed.lte(0)) return D(1);
  const r = given.div(needed);
  return Decimal.max(0, Decimal.min(1, r));
}

export function ageCurve(ageDays: number, productiveFromDay: number, declineFromDay: number, productiveUntilDay?: number): Decimal {
  if (ageDays < productiveFromDay) return D(0);
  if (ageDays <= declineFromDay) return D(1);
  const until = productiveUntilDay ?? declineFromDay + DEFAULT_DECLINE_SPAN_DAYS;
  if (ageDays >= until) return D(0);
  return D(until - ageDays).div(until - declineFromDay);
}

export function productivityBp(s: AnimalState, age: Decimal, fedRatio: Decimal, wateredRatio: Decimal, season: Decimal = D(1)): number {
  const p = age
    .mul(D(1).minus(D(s.hungerBp).div(BP)).pow(1.5))
    .mul(D(1).minus(D(s.thirstBp).div(BP)).pow(2))
    .mul(D(1).minus(D(s.stressBp).div(20000)))
    .mul(D(s.healthBp).div(BP))
    .mul(fedRatio)
    .mul(wateredRatio)
    .mul(season);
  return clampBp(p.mul(BP).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber());
}

/** Evaluates one game day for a batch. */
export function evaluateDay(prev: AnimalState, input: DayInput): DayResult {
  const fedRatio = ratio(input.feedGiven, input.feedNeeded);
  const wateredRatio = ratio(input.waterGiven, input.waterNeeded);
  const feedShort = D(1).minus(fedRatio);
  const waterShort = D(1).minus(wateredRatio);

  // shortfall raises the level; only a fully covered day lets it recover
  const hunger = clampBp(prev.hungerBp + (feedShort.isZero() ? -HUNGER_PER_DAY_BP : feedShort.mul(HUNGER_PER_DAY_BP).toNumber()));
  const thirst = clampBp(prev.thirstBp + (waterShort.isZero() ? -THIRST_PER_DAY_BP : waterShort.mul(THIRST_PER_DAY_BP).toNumber()));
  const stress = clampBp(prev.stressBp - STRESS_DECAY_BP + (input.extraStressBp ?? 0));

  let health = prev.healthBp - Math.round(((hunger + thirst) / BP) * HEALTH_PENALTY_BP);
  if (feedShort.isZero() && waterShort.isZero() && hunger === 0 && thirst === 0) health += HEALTH_RECOVERY_BP;
  health = clampBp(health);

  const age = ageCurve(input.ageDays, input.productiveFromDay, input.declineFromDay, input.productiveUntilDay);
  const state = { healthBp: health, hungerBp: hunger, thirstBp: thirst, stressBp: stress };
  const dead = health <= 0;
  const prod = dead ? 0 : productivityBp(state, age, fedRatio, wateredRatio, input.seasonFactor ?? D(1));
  return { ...state, productivityBp: prod, dead, fedRatio, wateredRatio };
}

/**
 * Day output: headCount × outputPerDay × productivityBp/10000 + carried fraction.
 * Returns whole units to receive into inventory and the fraction to carry.
 */
export function dayOutput(headCount: bigint, outputPerDay: Decimal, prodBp: number, accum: Decimal): { whole: Decimal; carry: Decimal } {
  const total = D(headCount.toString()).mul(outputPerDay).mul(prodBp).div(BP).plus(accum);
  const whole = total.floor();
  // carry is stored as numeric(20,4)
  const carry = total.minus(whole).toDecimalPlaces(4, Decimal.ROUND_DOWN);
  return { whole, carry };
}

/**
 * Per-tick share of a daily need, allocated cumulatively so the day sums EXACTLY to dailyNeed at 4 dp.
 * position is 1..ticksPerDay (tick 24 of a 24-tick day = position 24).
 */
export function tickAllocation(dailyNeed: Decimal, position: number, ticksPerDay: number): Decimal {
  const cum = (k: number) => dailyNeed.mul(k).div(ticksPerDay).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  return cum(position).minus(cum(position - 1));
}

/** Position of a tick inside its game day: 1..ticksPerDay. Day N = ticks (N-1)·T+1 … N·T. */
export function dayPosition(tick: bigint, ticksPerDay: number): number {
  const r = Number(tick % BigInt(ticksPerDay));
  return r === 0 ? ticksPerDay : r;
}

/** First tick of the game day that ends at (or contains) the given tick. */
export function dayStartTick(tick: bigint, ticksPerDay: number): bigint {
  return tick - BigInt(dayPosition(tick, ticksPerDay)) + 1n;
}
