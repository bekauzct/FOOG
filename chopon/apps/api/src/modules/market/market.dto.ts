import { Errors } from '../../common/errors';
import { D, Decimal } from '../../common/money';

export interface CreateOrderDto {
  productSku?: string;
  productId?: string;
  side: 'buy' | 'sell';
  type: 'limit' | 'market';
  quantity: Decimal;
  limitPrice: bigint | null;
  warehouseId: string;
  minQuality: number;
}

const ALLOWED = new Set(['productSku', 'productId', 'side', 'type', 'quantity', 'limitPrice', 'warehouseId', 'minQuality', 'deliveryTerms']);
/** Client must never send prices/costs/balances beyond limitPrice (API.md §1.1). */
const FORBIDDEN_RE = /(price|cost|balance|fee|amount|escrow|total|productivity|value|tiyin|vsom)/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEC_RE = /^\d{1,16}(\.\d{1,4})?$/;
const INT_RE = /^[1-9]\d{0,17}$/;

/** Pure validation of POST /market/orders body. Throws 400 forbidden_field / validation_failed. */
export function parseCreateOrder(body: unknown): CreateOrderDto {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Errors.validation({ reason: 'body_required' });
  const b = body as Record<string, unknown>;
  for (const k of Object.keys(b)) {
    if (ALLOWED.has(k)) continue;
    if (FORBIDDEN_RE.test(k)) throw Errors.forbiddenField(k);
    throw Errors.validation({ field: k, reason: 'unknown_field' });
  }
  const errs: Record<string, string> = {};
  const sku = typeof b.productSku === 'string' && b.productSku ? b.productSku : undefined;
  const pid = typeof b.productId === 'string' && UUID_RE.test(b.productId) ? b.productId : undefined;
  if (!sku && !pid) errs.productSku = 'required';
  if (b.side !== 'buy' && b.side !== 'sell') errs.side = 'buy|sell';
  if (b.type !== 'limit' && b.type !== 'market') errs.type = 'limit|market';
  if (typeof b.quantity !== 'string' || !DEC_RE.test(b.quantity) || D(b.quantity).lte(0)) errs.quantity = 'positive decimal string, max 4 dp';
  if (typeof b.warehouseId !== 'string' || !UUID_RE.test(b.warehouseId)) errs.warehouseId = 'uuid';
  let limitPrice: bigint | null = null;
  if (b.type === 'limit') {
    if (typeof b.limitPrice !== 'string' || !INT_RE.test(b.limitPrice)) errs.limitPrice = 'required tiyin integer string';
    else limitPrice = BigInt(b.limitPrice);
  } else if (b.limitPrice !== undefined && b.limitPrice !== null) {
    errs.limitPrice = 'not allowed for market orders';
  }
  let minQuality = 0;
  if (b.minQuality !== undefined && b.minQuality !== null) {
    if (typeof b.minQuality !== 'number' || !Number.isInteger(b.minQuality) || b.minQuality < 0 || b.minQuality > 100) {
      errs.minQuality = 'integer 0..100';
    } else minQuality = b.minQuality;
  }
  if (Object.keys(errs).length) throw Errors.validation(errs);
  return {
    productSku: sku,
    productId: pid,
    side: b.side as 'buy' | 'sell',
    type: b.type as 'limit' | 'market',
    quantity: D(b.quantity as string),
    limitPrice,
    warehouseId: b.warehouseId as string,
    minQuality,
  };
}
