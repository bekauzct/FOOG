import { describe, expect, it } from 'vitest';
import { AppError } from '../../common/errors';
import { parseCreateOrder } from './market.dto';

const W = '11111111-1111-4111-8111-111111111111';
const base = { productSku: 'egg', side: 'buy', type: 'limit', quantity: '1.5', limitPrice: '80000', warehouseId: W };
const code = (b: unknown) => {
  try { parseCreateOrder(b); return 'ok'; } catch (e) { return (e as AppError).code; }
};

describe('parseCreateOrder', () => {
  it('accepts a valid limit order', () => {
    const d = parseCreateOrder(base);
    expect(d.limitPrice).toBe(80000n);
    expect(d.quantity.toString()).toBe('1.5');
    expect(d.minQuality).toBe(0);
  });
  it('rejects client-sent money fields with forbidden_field', () => {
    for (const k of ['price', 'cost', 'balance', 'fee', 'amount', 'escrowHeld', 'totalCost', 'unitPrice']) {
      expect(code({ ...base, [k]: '1' })).toBe('forbidden_field');
    }
  });
  it('validation errors', () => {
    expect(code({ ...base, foo: 1 })).toBe('validation_failed');
    expect(code({ ...base, quantity: '0' })).toBe('validation_failed');
    expect(code({ ...base, quantity: '1.00001' })).toBe('validation_failed');
    expect(code({ ...base, limitPrice: '12.5' })).toBe('validation_failed');
    expect(code({ ...base, type: 'market' })).toBe('validation_failed'); // market with price
    expect(code({ ...base, type: 'market', limitPrice: undefined })).toBe('ok');
    expect(code({ ...base, minQuality: 101 })).toBe('validation_failed');
    expect(code({ ...base, warehouseId: 'x' })).toBe('validation_failed');
  });
});
