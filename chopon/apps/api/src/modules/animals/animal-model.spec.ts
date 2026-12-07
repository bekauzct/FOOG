import { describe, expect, it } from 'vitest';
import { D } from '../../common/money';
import {
  ageCurve, AnimalState, dayOutput, dayPosition, dayStartTick, evaluateDay, ratio, STRESS_UNPAID_FEE_BP, tickAllocation,
} from './animal-model';

const healthy: AnimalState = { healthBp: 10000, hungerBp: 0, thirstBp: 0, stressBp: 0 };
const base = { ageDays: 10, productiveFromDay: 0, declineFromDay: 300 };
const day = (feedFrac: string, waterFrac = '1') => ({
  ...base,
  feedNeeded: D('0.12'),
  feedGiven: D('0.12').mul(feedFrac),
  waterNeeded: D('0.25'),
  waterGiven: D('0.25').mul(waterFrac),
});

describe('animal model', () => {
  it('fully fed healthy hen → 100% productivity, 0.8 eggs/day', () => {
    const r = evaluateDay(healthy, day('1'));
    expect(r.productivityBp).toBe(10000);
    expect(r).toMatchObject({ hungerBp: 0, thirstBp: 0, healthBp: 10000, dead: false });
    const out = dayOutput(1n, D('0.8'), r.productivityBp, D(0));
    expect(out.whole.toString()).toBe('0');
    expect(out.carry.toString()).toBe('0.8');
  });

  it('no feed for one day → productivity 0 (product only from consumed feed)', () => {
    const r = evaluateDay(healthy, day('0'));
    expect(r.productivityBp).toBe(0);
    expect(r.hungerBp).toBe(2500);
    expect(r.healthBp).toBe(9500);
  });

  it('2 days without feed → ≈0 productivity even if fed partially on day 3', () => {
    let s: AnimalState = healthy;
    s = evaluateDay(s, day('0'));
    const d2 = evaluateDay(s, day('0'));
    expect(d2.productivityBp).toBe(0);
    expect(d2.hungerBp).toBe(5000);
    expect(d2.healthBp).toBe(8500); // health starts dropping
  });

  it('7 days without feed → dead', () => {
    let s: AnimalState = healthy;
    const healths: number[] = [];
    let dead = false;
    for (let i = 0; i < 7; i++) {
      const r = evaluateDay(s, day('0'));
      healths.push(r.healthBp);
      dead = r.dead;
      s = r;
      if (i < 6) expect(r.dead).toBe(false);
    }
    expect(healths).toEqual([9500, 8500, 7000, 5000, 3000, 1000, 0]);
    expect(dead).toBe(true);
  });

  it('half feed → hunger +1250, then recovers when fed again', () => {
    const r = evaluateDay(healthy, day('0.5'));
    expect(r.hungerBp).toBe(1250);
    const h = evaluateDay({ ...healthy, hungerBp: 4000 }, day('0.5'));
    expect(h.hungerBp).toBe(5250);
    const full = evaluateDay({ ...healthy, hungerBp: 4000 }, day('1'));
    expect(full.hungerBp).toBe(1500);
    // (1-0.15)^1.5 × health 9700 → < 100%
    expect(full.productivityBp).toBeLessThan(10000);
    expect(full.productivityBp).toBe(Math.round(Math.pow(0.85, 1.5) * 0.97 * 10000));
  });

  it('water shortfall hurts more than feed shortfall', () => {
    const noWater = evaluateDay({ ...healthy, thirstBp: 0 }, day('1', '0'));
    expect(noWater.thirstBp).toBe(5000);
    expect(noWater.productivityBp).toBe(0);
    const partial = evaluateDay(healthy, day('1', '0.8'));
    const partialFeed = evaluateDay(healthy, day('0.8', '1'));
    expect(partial.thirstBp).toBeGreaterThan(partialFeed.hungerBp);
  });

  it('stress from unpaid service fee reduces productivity next day', () => {
    const r = evaluateDay({ ...healthy, stressBp: STRESS_UNPAID_FEE_BP }, day('1'));
    expect(r.stressBp).toBe(500);
    expect(r.productivityBp).toBe(9750);
  });

  it('age curve: before productive age 0, decline after 300, 0 at 400', () => {
    expect(ageCurve(5, 20, 300).toNumber()).toBe(0);
    expect(ageCurve(20, 20, 300).toNumber()).toBe(1);
    expect(ageCurve(350, 20, 300).toNumber()).toBe(0.5);
    expect(ageCurve(400, 20, 300).toNumber()).toBe(0);
    expect(ageCurve(350, 20, 300, 500).toNumber()).toBe(0.75);
  });

  it('ratio clamps and handles zero need', () => {
    expect(ratio(D(2), D(1)).toNumber()).toBe(1);
    expect(ratio(D(0), D(0)).toNumber()).toBe(1);
    expect(ratio(D('-1'), D(1)).toNumber()).toBe(0);
  });

  it('dayOutput carries fractions and floors whole units', () => {
    const a = dayOutput(1n, D('0.8'), 9750, D('0.8'));
    expect(a.whole.toString()).toBe('1');
    expect(a.carry.toString()).toBe('0.58');
    const b = dayOutput(120n, D('0.8'), 10000, D(0));
    expect(b.whole.toString()).toBe('96');
  });

  it('tick allocation sums exactly to daily need', () => {
    for (const need of ['0.25', '0.12', '14.4', '0.0001']) {
      let sum = D(0);
      for (let k = 1; k <= 24; k++) sum = sum.plus(tickAllocation(D(need), k, 24));
      expect(sum.toString()).toBe(D(need).toString());
    }
    expect(tickAllocation(D('0.12'), 1, 24).toString()).toBe('0.005');
  });

  it('day position / start', () => {
    expect(dayPosition(1n, 24)).toBe(1);
    expect(dayPosition(24n, 24)).toBe(24);
    expect(dayPosition(25n, 24)).toBe(1);
    expect(dayStartTick(48n, 24)).toBe(25n);
    expect(dayStartTick(30n, 24)).toBe(25n);
  });
});
