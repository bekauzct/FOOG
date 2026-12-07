'use client';
/**
 * Cho'pon AI — the ONLY place that talks HTTP to the API.
 *
 * All endpoint paths, request bodies and assumed response shapes live here so they can be
 * adapted to the real NestJS responses in one file. Components only use the typed `api.*`
 * functions and the domain types exported below.
 *
 * Conventions (docs/API.md):
 *  - base path /api/v1 (proxied by next.config rewrites to API_URL)
 *  - cookie auth (chopon_at / chopon_rt httpOnly, chopon_csrf readable) → credentials: 'include'
 *  - X-CSRF-Token on every non-GET, X-Org-Id on business requests
 *  - Idempotency-Key on money/asset POST/DELETE (caller supplies it, reused on retry)
 *  - money = tiyin integer strings, quantities = decimal strings
 */
import { useUiStore } from './store';

// basePath is not applied to fetch() automatically, so prefix it here.
const BASE = `${(process.env.NEXT_PUBLIC_BASE_PATH ?? '').replace(/\/$/, '')}/api/v1`;

// ─────────────────────────── Domain types (match apps/api controllers) ───────────────────────────

export type Tiyin = string;
export type Decimal = string;
/** bigint ticks/days serialized as strings by the API */
export type Tick = string;

export interface Paged<T> {
  data: T[];
  page?: { nextCursor?: string | null; limit?: number };
}

export interface OrgMembership {
  id: string;
  name: string;
  kind: string; // player | npc | system ...
  memberRole: string;
  worldId: string;
}

/** GET /users/me */
export interface Me {
  id: string;
  name: string;
  phone?: string | null;
  locale?: string;
  roles: string[];
  organizations: OrgMembership[];
}

/** POST /auth/telegram/start */
export interface TelegramStart {
  nonce: string;
  botUrl: string;
  expiresAt?: string;
}

/** POST /auth/telegram/verify → {status:'pending'} | {status:'ok', ...tokens}; 410 nonce_expired → 'expired' */
export type TelegramVerify = { status: 'pending' } | { status: 'ok' } | { status: 'expired' };

/** GET /clock */
export interface GameClock {
  worldId: string;
  currentTick: Tick;
  gameDay: Tick; // 0-based = currentTick / ticksPerGameDay
  ticksPerGameDay: number;
  realSecondsPerTick?: number;
  paused: boolean;
  season?: string;
}

export interface LedgerAccount {
  accountId: string | null;
  code: string; // cash | escrow | ...
  type: string;
  currency: string;
  balance: Tiyin;
}

/** GET /wallets → {data: Wallets} */
export interface Wallets {
  orgId: string;
  currency: string;
  cash: Tiyin;
  accounts: LedgerAccount[];
}

export interface PortfolioAnimal {
  batchId: string;
  breed: string;
  headCount: string;
  purchaseCost: Tiyin;
  marketValue: Tiyin;
  productivityBp: number;
  healthBp: number;
  status: string;
}

/** GET /investments/portfolio */
export interface Portfolio {
  cash: Tiyin;
  assets: PortfolioAnimal[];
  assetsValue: Tiyin;
  inventory: Array<{ sku: string; unit: string; quantity: Decimal; costBasis: Tiyin }>;
  inventoryValue: Tiyin;
  todayRevenue: Tiyin;
  todayExpense: Tiyin; // positive number = spent
  totalRevenue: Tiyin;
  totalExpense: Tiyin;
  capitalIn: Tiyin;
  equity: Tiyin;
  pnl: Tiyin; // equity - capitalIn
  gameTick: Tick;
}

/** GET /farms/animals → {data: AnimalBatch[]} */
export interface AnimalBatch {
  id: string;
  breed: string;
  headCount: string;
  status: string; // alive | sold | dead
  hostOrgId: string;
  feedWarehouseId?: string;
  outputWarehouseId?: string;
  ageDays: string;
  healthBp: number;
  hungerBp: number;
  thirstBp: number;
  stressBp: number;
  productivityBp: number;
  autoFeed: boolean;
  purchaseCost: Tiyin;
  marketValue: Tiyin;
  feedKgPerDay: Decimal | null;
  version: number;
}

export interface FeedingPolicy {
  autoFeed: boolean;
}

/** POST /investments/starter-kit (201) */
export interface StarterKitResult {
  batchId: string;
  bonus: Tiyin;
  henPrice: Tiyin;
  feedQuantity: Decimal;
  feedUnit: string;
  feedPrice: Tiyin;
  total: Tiyin;
  cash: Tiyin;
  gameTick: Tick;
}

/** GET /warehouses → {items} — own warehouses + host warehouses where the org owns stock */
export interface Warehouse {
  id: string;
  orgId: string;
  name: string;
  warehouseType: string;
  storageClass: string;
  capacity: Decimal;
  locationId: string;
  locationName: string;
  own: boolean;
}

/** GET /inventory/batches → {items} */
export interface InventoryBatch {
  id: string;
  warehouseId: string;
  warehouseName: string;
  productId: string;
  productSku: string;
  unit: string;
  quantity: Decimal;
  reserved: Decimal;
  available: Decimal;
  quality: number;
  costBasis: Tiyin;
  producedTick: Tick | null;
  expiresTick: Tick | null;
}

/** GET /catalog/products → {items} */
export interface Product {
  id: string;
  sku: string;
  nameKey: string;
  category: string;
  unit: string;
  storageClass: string;
  perishable: boolean;
  shelfLifeTicks: number | null;
}

export interface BookLevel {
  price: Tiyin;
  quantity: Decimal;
  orders: number;
}

/** GET /market/products/:sku/book */
export interface OrderBook {
  productId: string;
  sku: string;
  unit: string;
  reference: Tiyin;
  band: { low: Tiyin; high: Tiyin };
  bids: BookLevel[];
  asks: BookLevel[];
}

export interface PriceCandle {
  gameDay: Tick;
  open: Tiyin;
  high: Tiyin;
  low: Tiyin;
  close: Tiyin;
  volume: Decimal;
}

export type OrderSide = 'buy' | 'sell';

export interface MarketOrder {
  id: string;
  productId: string;
  side: OrderSide;
  type: string;
  limitPrice: Tiyin | null;
  quantity: Decimal;
  filled: Decimal;
  minQuality: number;
  warehouseId: string;
  escrowHeld: Tiyin;
  status: string; // open | partially_filled | filled | cancelled
  version: number;
  createdAt: string;
}

export interface MarketTrade {
  id: string;
  productId: string;
  buyOrderId: string;
  sellOrderId: string;
  buyerOrgId: string;
  sellerOrgId: string;
  quantity: Decimal;
  price: Tiyin;
  amount: Tiyin;
  fee: Tiyin;
  status: string; // awaiting_delivery | settled | failed
  shipmentId: string | null;
  gameTick: Tick;
  createdAt: string;
}

/** GET /orders */
export interface MyOrders {
  orders: MarketOrder[];
  trades: MarketTrade[];
}

/** POST /market/orders (201) */
export interface PlaceOrderResult {
  order: MarketOrder;
  trades: MarketTrade[];
}

export interface NewOrderInput {
  productSku: string;
  side: OrderSide;
  quantity: Decimal;
  limitPrice: Tiyin;
  warehouseId: string;
}

export interface ShipmentEvent {
  status: string;
  gameTick: Tick;
  note: string | null;
  createdAt: string;
}

/** GET /logistics/shipments → {data}; detail (GET /logistics/shipments/:id) adds items + events */
export interface Shipment {
  id: string;
  carrierOrgId: string;
  fromWarehouseId: string;
  toWarehouseId: string;
  distanceKm: Decimal;
  cost: Tiyin;
  payerOrgId: string;
  tradeId: string | null;
  status: string; // pending | in_transit | delivered
  departTick: Tick | null;
  etaTick: Tick | null;
  deliveredTick: Tick | null;
  createdAt: string;
}

export interface ShipmentDetail extends Shipment {
  items: Array<{ productId: string; quantity: Decimal; costBasis: Tiyin; quality: number; expiresTick: Tick | null; ownerOrgId: string }>;
  events: ShipmentEvent[];
}

/** GET /transactions → {data, page} */
export interface Transaction {
  id: string;
  txType: string;
  referenceType: string | null;
  referenceId: string | null;
  gameTick: Tick | null;
  status: string;
  memo: string | null;
  reversalOf: string | null;
  createdAt: string;
  netAmount: Tiyin; // sum of the org's own postings (signed)
  postings: Array<{ accountId: string; code: string; amount: Tiyin; currency: string }>;
}

// ─────────────────────────── Errors ───────────────────────────

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown; traceId?: string };
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
    public traceId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
  /** Network failure / 5xx / 429 → safe to retry with the SAME Idempotency-Key. */
  get retryable(): boolean {
    return this.status === 0 || this.status >= 500 || this.status === 429;
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}

// ─────────────────────────── Transport ───────────────────────────

let onUnauthorized: (() => void) | null = null;
/** Registered by the app shell: redirect to the login page. */
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const m = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.$?*|{}()[\]\\/+^]/g, '\\$&') + '=([^;]*)'));
  return m ? decodeURIComponent(m[1]!) : null;
}

export function newIdempotencyKey(): string {
  const c: Crypto = globalThis.crypto;
  if (typeof c.randomUUID === 'function') return c.randomUUID();
  // Fallback for non-secure contexts (e.g. plain http on a LAN IP) where randomUUID is unavailable
  const b = new Uint8Array(16);
  c.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOpts {
  body?: unknown;
  query?: Record<string, string | number | undefined | null>;
  idempotencyKey?: string;
  /** send X-Org-Id (default true) */
  org?: boolean;
  /** don't attempt refresh / redirect on 401 */
  noAuthRetry?: boolean;
  signal?: AbortSignal;
}

let refreshInFlight: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(`${BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: csrfHeaders(),
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        setTimeout(() => (refreshInFlight = null), 0);
      }
    })();
  }
  return refreshInFlight;
}

function csrfHeaders(): Record<string, string> {
  const t = readCookie('chopon_csrf');
  return t ? { 'X-CSRF-Token': t } : {};
}

function buildUrl(path: string, query?: RequestOpts['query']): string {
  const qs = new URLSearchParams();
  if (query) for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
  const s = qs.toString();
  return `${BASE}${path}${s ? `?${s}` : ''}`;
}

async function request<T>(method: Method, path: string, opts: RequestOpts = {}, isRetry = false): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (typeof document !== 'undefined' && document.documentElement.lang) headers['Accept-Language'] = document.documentElement.lang;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') Object.assign(headers, csrfHeaders());
  if (opts.org !== false) {
    const orgId = useUiStore.getState().orgId;
    if (orgId) headers['X-Org-Id'] = orgId;
  }
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  let res: Response;
  try {
    res = await fetch(buildUrl(path, opts.query), {
      method,
      headers,
      credentials: 'include',
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      signal: opts.signal,
      cache: 'no-store',
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ApiError(0, 'network_error', 'Server bilan aloqa yo‘q');
  }

  if (res.status === 401 && !opts.noAuthRetry) {
    if (!isRetry && (await refreshSession())) return request<T>(method, path, opts, true);
    onUnauthorized?.();
    throw new ApiError(401, 'unauthorized', 'Sessiya tugagan, qayta kiring');
  }

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const err = (json as ApiErrorBody | null)?.error;
    throw new ApiError(res.status, err?.code ?? `http_${res.status}`, err?.message ?? res.statusText ?? 'Xatolik', err?.details, err?.traceId);
  }
  return json as T;
}

// ─────────────────────────── Envelope helpers ───────────────────────────

/** Lists come as {data: T[]} or {items: T[]} (or a bare array). */
function asList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === 'object') {
    const o = res as Record<string, unknown>;
    if (Array.isArray(o.data)) return o.data as T[];
    if (Array.isArray(o.items)) return o.items as T[];
  }
  return [];
}

// ─────────────────────────── Endpoints ───────────────────────────

export const api = {
  // auth / users
  telegramStart: () => request<TelegramStart>('POST', '/auth/telegram/start', { org: false, noAuthRetry: true, body: {} }),
  telegramVerify: async (nonce: string): Promise<TelegramVerify> => {
    try {
      const r = await request<{ status?: string }>('POST', '/auth/telegram/verify', { org: false, noAuthRetry: true, body: { nonce } });
      return r?.status === 'ok' ? { status: 'ok' } : { status: 'pending' };
    } catch (e) {
      if (isApiError(e) && (e.status === 410 || e.code === 'nonce_expired')) return { status: 'expired' };
      throw e;
    }
  },
  /** Dev-only login (API AUTH_DEV_LOGIN=true). Sets chopon_at / chopon_rt / chopon_csrf cookies. */
  devLogin: (input: { phone: string; name: string }) =>
    request<unknown>('POST', '/auth/dev-login', { org: false, noAuthRetry: true, body: input }),
  logout: () => request<unknown>('POST', '/auth/logout', { org: false, noAuthRetry: true, body: {} }),
  me: () => request<Me>('GET', '/users/me', { org: false }),

  // world clock (auth only, no org)
  clock: () => request<GameClock>('GET', '/clock', { org: false }),

  // catalog
  products: async () => asList<Product>(await request<unknown>('GET', '/catalog/products', { org: false })),

  // wallets / transactions / portfolio
  wallets: async () => (await request<{ data: Wallets }>('GET', '/wallets')).data,
  transactions: async (cursor?: string) => {
    const raw = await request<Paged<Transaction>>('GET', '/transactions', { query: { limit: 50, cursor } });
    return { data: raw?.data ?? [], nextCursor: raw?.page?.nextCursor ?? null };
  },
  portfolio: () => request<Portfolio>('GET', '/investments/portfolio'),
  starterKit: (idempotencyKey: string) => request<StarterKitResult>('POST', '/investments/starter-kit', { idempotencyKey, body: {} }),

  // animals
  animals: async () => asList<AnimalBatch>(await request<unknown>('GET', '/farms/animals')),
  setFeedingPolicy: (batchId: string, policy: FeedingPolicy) =>
    request<AnimalBatch>('PUT', `/animals/batches/${encodeURIComponent(batchId)}/feeding-policy`, { body: policy }),

  // warehouses / inventory
  warehouses: async () => asList<Warehouse>(await request<unknown>('GET', '/warehouses')),
  inventoryBatches: async (warehouseId?: string) =>
    asList<InventoryBatch>(await request<unknown>('GET', '/inventory/batches', { query: { warehouseId } })),

  // market (all org-scoped: X-Org-Id selects the world)
  orderBook: (sku: string) => request<OrderBook>('GET', `/market/products/${encodeURIComponent(sku)}/book`),
  prices: async (sku: string) =>
    asList<PriceCandle>(await request<unknown>('GET', `/market/products/${encodeURIComponent(sku)}/prices`, { query: { limit: 60 } })),
  placeOrder: (input: NewOrderInput, idempotencyKey: string) =>
    request<PlaceOrderResult>('POST', '/market/orders', {
      idempotencyKey,
      body: {
        productSku: input.productSku,
        side: input.side,
        type: 'limit',
        quantity: input.quantity,
        limitPrice: input.limitPrice,
        warehouseId: input.warehouseId,
      },
    }),
  cancelOrder: (orderId: string, idempotencyKey: string) =>
    request<{ order: MarketOrder }>('DELETE', `/market/orders/${encodeURIComponent(orderId)}`, { idempotencyKey }),
  myOrders: async (): Promise<MyOrders> => {
    const r = await request<Partial<MyOrders>>('GET', '/orders');
    return { orders: r?.orders ?? [], trades: r?.trades ?? [] };
  },

  // logistics
  shipments: async () => asList<Shipment>(await request<unknown>('GET', '/logistics/shipments')),
  shipment: (id: string) => request<ShipmentDetail>('GET', `/logistics/shipments/${encodeURIComponent(id)}`),
};

/** Query keys in one place so mutations can invalidate precisely. */
export const qk = {
  me: ['me'] as const,
  products: ['products'] as const,
  shipment: (org: string | null, id: string) => ['shipment', org, id] as const,
  clock: ['clock'] as const,
  wallets: (org: string | null) => ['wallets', org] as const,
  portfolio: (org: string | null) => ['portfolio', org] as const,
  animals: (org: string | null) => ['animals', org] as const,
  warehouses: (org: string | null) => ['warehouses', org] as const,
  inventory: (org: string | null, wh?: string) => ['inventory', org, wh ?? 'all'] as const,
  book: (sku: string) => ['book', sku] as const,
  prices: (sku: string) => ['prices', sku] as const,
  orders: (org: string | null) => ['orders', org] as const,
  shipments: (org: string | null) => ['shipments', org] as const,
  transactions: (org: string | null) => ['transactions', org] as const,
};
