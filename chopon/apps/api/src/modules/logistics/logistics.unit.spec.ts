import { describe, expect, it } from 'vitest';
import { ECONOMY_CONFIG_V1 } from '../config/economy-config';
import { shippingQuote } from './logistics.service';

describe('shippingQuote', () => {
  it('cost = vsomPerKm × km (tiyin), eta = ceil(km × ticksPerKm)', () => {
    const q = shippingQuote(ECONOMY_CONFIG_V1);
    expect(q.cost).toBe(24000n); // 20 VSOM × 12 km
    expect(q.etaTicks).toBe(3n);
    expect(shippingQuote(ECONOMY_CONFIG_V1, '13').etaTicks).toBe(4n); // 3.25 → 4
    expect(shippingQuote(ECONOMY_CONFIG_V1, '0.5').cost).toBe(1000n);
  });
});
