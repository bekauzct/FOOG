import { describe, expect, it } from 'vitest';
import { computeTotals, fmt, pctLabel, parseAmount, fmtDate, parsePeriod, inPeriod, type Category } from '../src/lib/calc';
import { normalizePhone, maskPhone } from '../src/lib/phone';
import { validRedirectUri } from '../src/lib/oauth';
import sample from '../src/data/seed.json';

const sheep = sample.sheep.map((s, i) => ({ id: `s${i}`, purchasePrice: s.purchasePrice, status: 'ACTIVE' as const }));
const expenses = sample.expenses.map((e) => ({ category: e.category as Category, amount: e.amount, sheepId: null }));

describe('computeTotals — namuna maʼlumot (seed.json)', () => {
  const t = computeTotals(sheep, expenses);
  it('toifalar', () => {
    expect(t.sums.BUY).toBe(sample.expectedTotals.BUY);
    expect(t.sums.FEED).toBe(sample.expectedTotals.FEED);
    expect(t.sums.MED).toBe(sample.expectedTotals.MED);
  });
  it('jami = 18 390 000', () => expect(t.total).toBe(18_390_000));
  it('1 qoʻyga = 6 130 000', () => expect(t.perSheep).toBe(6_130_000));
  it('boqish xarajati % = 8.2', () => expect(t.feedingPct).toBe(8.2));
  it('umumiy ulush qoʻylarga teng boʻlinadi', () => {
    expect(t.sharedPerSheep).toBe(Math.round(1_390_000 / 3));
    expect(t.perSheepCost.s0.total).toBe(6_000_000 + t.sharedPerSheep);
  });
});

describe('computeTotals — chekka holatlar', () => {
  it('boʻsh ferma', () => {
    const t = computeTotals([], []);
    expect(t.total).toBe(0);
    expect(t.perSheep).toBe(0);
    expect(t.feedingPct).toBe(0);
  });
  it('faqat faol qoʻylarga boʻlinadi; bogʻlangan xarajat oʻsha qoʻyga', () => {
    const t = computeTotals(
      [
        { id: 'a', purchasePrice: 1000, status: 'ACTIVE' },
        { id: 'b', purchasePrice: 1000, status: 'SOLD' },
      ],
      [
        { category: 'FEED', amount: 600, sheepId: null },
        { category: 'VET', amount: 50, sheepId: 'b' },
      ],
    );
    expect(t.activeCount).toBe(1);
    expect(t.perSheepCost.a.share).toBe(600);
    expect(t.perSheepCost.b).toEqual({ purchase: 1000, linked: 50, share: 0, total: 1050 });
    expect(t.total).toBe(2650);
    expect(t.perSheep).toBe(2650);
  });
});

describe('format', () => {
  it('fmt', () => {
    expect(fmt(18390000)).toBe('18 390 000');
    expect(fmt(0)).toBe('0');
    expect(fmt(999)).toBe('999');
  });
  it('pctLabel', () => {
    expect(pctLabel(17_000_000, 18_390_000)).toBe('92%');
    expect(pctLabel(1_310_000, 18_390_000)).toBe('7%');
    expect(pctLabel(80_000, 18_390_000)).toBe('0.4%');
  });
  it('parseAmount', () => {
    expect(parseAmount('75 000')).toBe(75000);
    expect(parseAmount('abc')).toBeNaN();
  });
  it('fmtDate DD.MM.YYYY', () => expect(fmtDate(new Date('2026-11-29T09:00:00Z'))).toBe('29.11.2026'));
  it('davr', () => {
    const d = new Date('2026-11-29T09:00:00Z');
    expect(inPeriod(d, parsePeriod('2026-11'))).toBe(true);
    expect(inPeriod(d, parsePeriod('2026-10'))).toBe(false);
    expect(inPeriod(d, parsePeriod('2026'))).toBe(true);
    expect(inPeriod(d, parsePeriod(null))).toBe(true);
  });
});

describe('telefon', () => {
  it('normalize', () => {
    expect(normalizePhone('+998 90 123 45 67')).toBe('+998901234567');
    expect(normalizePhone('901234567')).toBe('+998901234567');
    expect(normalizePhone('+7 900 123')).toBeNull();
  });
  it('mask', () => expect(maskPhone('998901234567')).toBe('+998 90 123 45 67'));
});

describe('OAuth redirect_uri', () => {
  it('ruxsat etilganlar', () => {
    expect(validRedirectUri('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(validRedirectUri('http://localhost:6274/callback')).toBe(true);
    expect(validRedirectUri('cursor://anysphere.cursor-retrieval/oauth/callback')).toBe(true);
  });
  it('rad etilganlar', () => {
    expect(validRedirectUri('http://evil.com/cb')).toBe(false);
    expect(validRedirectUri('javascript:alert(1)')).toBe(false);
    expect(validRedirectUri('https://x.com/cb#frag')).toBe(false);
  });
});
