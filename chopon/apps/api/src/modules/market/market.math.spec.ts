import { describe, expect, it } from 'vitest';
import { D } from '../../common/money';
import {
  crosses, escrowAfterFill, fillEconomics, inBand, orderStatusAfter, planMatches, priceBand, RestingOrder, vwap,
} from './market.math';
import { npcPrice, sellerCap } from './npc-pricing';

const t0 = new Date('2026-01-01T00:00:00Z');
const at = (s: number) => new Date(t0.getTime() + s * 1000);
const r = (id: string, orgId: string, price: bigint, qty: string, sec = 0, minQ = 0): RestingOrder => ({
  id, orgId, limitPrice: price, remaining: D(qty), minQuality: minQ, createdAt: at(sec),
});

describe('price band', () => {
  it('±25% of 800 VSOM', () => {
    const b = priceBand(80000n, 2500);
    expect(b).toEqual({ reference: 80000n, low: 60000n, high: 100000n });
    expect(inBand(60000n, b)).toBe(true);
    expect(inBand(59999n, b)).toBe(false);
    expect(inBand(100001n, b)).toBe(false);
  });
  it('rounds low up and high down', () => {
    const b = priceBand(101n, 2500); // 75.75 .. 126.25
    expect(b.low).toBe(76n);
    expect(b.high).toBe(126n);
  });
});

describe('vwap', () => {
  it('weights by quantity, half-up', () => {
    expect(vwap([{ amount: 1000n, quantity: D(1) }, { amount: 4001n, quantity: D(4) }])).toBe(1000n);
    expect(vwap([{ amount: 3n, quantity: D(2) }])).toBe(2n); // 1.5 → 2
    expect(vwap([])).toBeNull();
  });
});

describe('fee math', () => {
  it('2% fee on amount, seller gets amount − fee', () => {
    const e = fillEconomics(80000n, D('3'), 200);
    expect(e).toEqual({ amount: 240000n, fee: 4800n, sellerNet: 235200n });
  });
  it('fractional quantity rounds half-up', () => {
    const e = fillEconomics(375000n, D('0.3600'), 200); // 135000 → fee 2700
    expect(e.amount).toBe(135000n);
    expect(e.fee).toBe(2700n);
    const odd = fillEconomics(333n, D('0.5'), 200); // 166.5 → 167 ; fee 3.34 → 3
    expect(odd.amount).toBe(167n);
    expect(odd.fee).toBe(3n);
  });
});

describe('escrowAfterFill', () => {
  it('refunds price improvement and keeps remainder escrow', () => {
    // buy 10 @ 900, held 9000; fill 4 @ 800 = 3200; remainder 6 needs 5400 → refund 400
    expect(escrowAfterFill(9000n, 900n, D(6), 3200n)).toEqual({ newEscrow: 5400n, refund: 400n });
  });
  it('full fill at limit leaves nothing', () => {
    expect(escrowAfterFill(9000n, 900n, D(0), 9000n)).toEqual({ newEscrow: 0n, refund: 0n });
  });
  it('never underflows', () => {
    expect(() => escrowAfterFill(100n, 900n, D(0), 101n)).toThrow();
  });
});

describe('matching plan', () => {
  it('limit cross with price-time priority and partial fills', () => {
    const book = [
      r('s3', 'B', 82000n, '5', 3),
      r('s1', 'B', 80000n, '2', 2),
      r('s2', 'C', 80000n, '2', 1), // same price, earlier → first
      r('s4', 'C', 90000n, '5', 0), // does not cross
    ];
    const fills = planMatches({ side: 'buy', orgId: 'A', limit: 85000n, quantity: D(6), minQuality: 0 }, book);
    expect(fills.map((f) => [f.restingId, f.quantity.toString(), f.price])).toEqual([
      ['s2', '2', 80000n],
      ['s1', '2', 80000n],
      ['s3', '2', 82000n],
    ]);
  });
  it('trade price is resting price; seller hits highest bid first', () => {
    const fills = planMatches({ side: 'sell', orgId: 'A', limit: 70000n, quantity: D(1), minQuality: 0 }, [
      r('b1', 'B', 75000n, '1', 0),
      r('b2', 'C', 79000n, '1', 5),
    ]);
    expect(fills).toEqual([{ restingId: 'b2', quantity: D(1), price: 79000n }]);
  });
  it('self-trade is skipped; only-self liquidity → no fills', () => {
    const book = [r('s1', 'A', 80000n, '3', 0), r('s2', 'B', 81000n, '1', 1)];
    const fills = planMatches({ side: 'buy', orgId: 'A', limit: 90000n, quantity: D(3), minQuality: 0 }, book);
    expect(fills.map((f) => f.restingId)).toEqual(['s2']);
    expect(planMatches({ side: 'buy', orgId: 'A', limit: 90000n, quantity: D(3), minQuality: 0 }, [book[0]])).toEqual([]);
  });
  it('quality filter: sell must guarantee buyer min quality', () => {
    const book = [r('s1', 'B', 80000n, '1', 0, 50), r('s2', 'B', 81000n, '1', 1, 90)];
    const fills = planMatches({ side: 'buy', orgId: 'A', limit: 90000n, quantity: D(2), minQuality: 80 }, book);
    expect(fills.map((f) => f.restingId)).toEqual(['s2']);
  });
  it('crosses helper', () => {
    expect(crosses('buy', 100n, 100n)).toBe(true);
    expect(crosses('buy', 100n, 101n)).toBe(false);
    expect(crosses('sell', 100n, 99n)).toBe(false);
  });
  it('status after fill', () => {
    expect(orderStatusAfter(D(5), D(0))).toBe('open');
    expect(orderStatusAfter(D(5), D(2))).toBe('partially_filled');
    expect(orderStatusAfter(D(5), D(5))).toBe('filled');
  });
});

describe('npc price formula', () => {
  const base = 80000n;
  it('balanced market → base', () => {
    expect(npcPrice({ basePrice: base, demand: D(10), supply: D(10), priceBandBp: 2500 })).toBe(80000n);
    expect(npcPrice({ basePrice: base, demand: D(0), supply: D(0), priceBandBp: 2500 })).toBe(80000n);
  });
  it('oversupply lowers price, clamped by band', () => {
    // imbalance = (10-20)/20 = -0.5; × 0.5 = -0.25 → 60000 (== band low)
    expect(npcPrice({ basePrice: base, demand: D(10), supply: D(20), priceBandBp: 2500 })).toBe(60000n);
    // no demand at all → -1 × 0.5 = -50% → clamped to -25%
    expect(npcPrice({ basePrice: base, demand: D(0), supply: D(5), priceBandBp: 2500 })).toBe(60000n);
    // mild: (10-12)/12 × 0.5 = -0.08333 → 73333
    expect(npcPrice({ basePrice: base, demand: D(10), supply: D(12), priceBandBp: 2500 })).toBe(73333n);
  });
  it('scarcity raises price up to band high', () => {
    expect(npcPrice({ basePrice: base, demand: D(10), supply: D(0), priceBandBp: 2500 })).toBe(100000n);
    expect(npcPrice({ basePrice: base, demand: D(10), supply: D(8), priceBandBp: 2500, elasticityBp: 10000 })).toBe(96000n);
  });
  it('seller cap', () => {
    expect(sellerCap(D(100), 500).toString()).toBe('5');
    expect(sellerCap(D('2.5'), 500).toFixed(4)).toBe('0.1250');
  });
});
