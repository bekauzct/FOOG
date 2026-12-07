import { describe, expect, it } from 'vitest';
import { buildTickContext, seasonOf, tickSeed } from './tick-math';
import { TickStageRegistry } from './tick-stage.registry';

describe('tick math', () => {
  it('seed is deterministic and in [0,1)', () => {
    const a = tickSeed('w1', 10n, 'e1');
    expect(tickSeed('w1', 10n, 'e1')).toBe(a);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(1);
    expect(tickSeed('w1', 11n, 'e1')).not.toBe(a);
    expect(tickSeed('w2', 10n, 'e1')).not.toBe(a);
    expect(tickSeed('w1', 10n, 'e2')).not.toBe(a);
  });

  it('seed is roughly uniform', () => {
    let sum = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) sum += tickSeed('w', BigInt(i), 'x');
    expect(sum / n).toBeGreaterThan(0.45);
    expect(sum / n).toBeLessThan(0.55);
  });

  it('context: day boundaries', () => {
    const c24 = buildTickContext('w', 24n, 24);
    expect(c24.isDayEnd).toBe(true);
    expect(c24.gameDay).toBe(1n);
    const c25 = buildTickContext('w', 25n, 24);
    expect(c25.isDayEnd).toBe(false);
    expect(c25.gameDay).toBe(1n);
    expect(c25.seed('a')).toBe(tickSeed('w', 25n, 'a'));
    expect(buildTickContext('w', 0n, 24).isDayEnd).toBe(false);
  });

  it('seasons cycle every gameDaysPerSeason', () => {
    expect(seasonOf(0n, 30)).toBe('spring');
    expect(seasonOf(30n, 30)).toBe('summer');
    expect(seasonOf(119n, 30)).toBe('winter');
    expect(seasonOf(120n, 30)).toBe('spring');
  });

  it('registry sorts by order and rejects duplicates', () => {
    const r = new TickStageRegistry();
    const mk = (name: string, order: number) => ({ name, order, run: async () => {} });
    const b = mk('b', 50);
    r.register(b);
    r.register(mk('a', 30));
    r.register(mk('c', 110));
    r.register(b); // same instance → no-op
    expect(r.list().map((s) => s.name)).toEqual(['a', 'b', 'c']);
    expect(() => r.register(mk('a', 1))).toThrow();
  });
});
