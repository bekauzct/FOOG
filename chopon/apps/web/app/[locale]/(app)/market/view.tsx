'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, qk, newIdempotencyKey, isApiError, type BookLevel, type MarketOrder, type OrderSide } from '@/lib/api';
import { useActionKey, retryTransient } from '@/lib/idempotency';
import { useInventory, useMyOrders, useOrderBook, useOrgId, usePrices, useProducts, useWarehouses } from '@/lib/queries';
import { formatDateTime, formatQty, formatTiyin, normalizeQuantity, parseVsomToTiyin, unitLabel } from '@/lib/format';
import { cn } from '@/lib/cn';
import { PageHeader } from '@/components/app/page-header';
import { Money, InGameNote } from '@/components/app/money';
import { EmptyState, QueryView, useErrorMessage } from '@/components/app/states';
import { StatusBadge, useProductName } from '@/components/app/labels';
import { PriceChart } from '@/components/app/price-chart';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input, Label, Select } from '@/components/ui/form';
import { Badge } from '@/components/ui/badge';

/** Tradable products in the MVP (economy config v1). */
const PRODUCTS = [
  { sku: 'egg', unit: 'pcs' },
  { sku: 'layer_feed', unit: 'kg' },
] as const;

const ORDER_TONES = { open: 'blue', partially_filled: 'amber', filled: 'green', cancelled: 'neutral' } as const;
const TRADE_TONES = { awaiting_delivery: 'amber', settled: 'green', failed: 'red' } as const;

function isZero(d: string): boolean {
  return /^0*(\.0*)?$/.test(d);
}

/** Exact decimal string addition (≤4 dp). */
function addDecimal(a: string, b: string): string {
  const sc = (x: string) => {
    const [i, f = ''] = x.split('.');
    return BigInt((i || '0') + f.padEnd(4, '0').slice(0, 4));
  };
  const n = sc(a) + sc(b);
  const s = n.toString().padStart(5, '0');
  return `${s.slice(0, -4)}.${s.slice(-4)}`;
}

/** qty (decimal string, ≤4 dp) × price (tiyin) → tiyin, rounded up. BigInt only. */
function estimateTiyin(qty: string, priceTiyin: string): string {
  const [i, f = ''] = qty.split('.');
  const scaled = BigInt((i ?? '0') + f.padEnd(4, '0').slice(0, 4));
  const prod = scaled * BigInt(priceTiyin);
  return ((prod + 9999n) / 10000n).toString();
}

function BookSide({ title, levels, side, unit }: { title: string; levels: BookLevel[]; side: OrderSide; unit: string }) {
  const t = useTranslations('market');
  const locale = useLocale();
  return (
    <div>
      <div className={cn('px-3 pb-1 pt-2 text-xs font-semibold', side === 'buy' ? 'text-forest-700 dark:text-forest-300' : 'text-clay-600 dark:text-red-300')}>{title}</div>
      {levels.length === 0 ? (
        <p className="px-3 py-3 text-xs text-charcoal-400">—</p>
      ) : (
        <Table>
          <THead>
            <TR>
              <TH>{t('price')}</TH>
              <TH className="text-right">{t('quantity')}</TH>
              <TH className="text-right">{t('ordersCount')}</TH>
            </TR>
          </THead>
          <TBody>
            {levels.slice(0, 10).map((l, idx) => (
              <TR key={`${l.price}-${idx}`}>
                <TD className="num font-medium">{formatTiyin(l.price, locale, { unit: false })}</TD>
                <TD className="num text-right">{formatQty(l.quantity, locale, unit)}</TD>
                <TD className="num text-right text-charcoal-500">{l.orders ?? '—'}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </div>
  );
}

function OrderForm({ sku, unit }: { sku: string; unit: string }) {
  const t = useTranslations('market');
    const locale = useLocale();
  const qc = useQueryClient();
  const org = useOrgId();
  const errMsg = useErrorMessage();
  const warehouses = useWarehouses();
  const inventory = useInventory();
  const { keyFor, settle } = useActionKey();

  const [side, setSide] = useState<OrderSide>('buy');
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [touched, setTouched] = useState(false);
  const [placed, setPlaced] = useState<MarketOrder | null>(null);

  // Available stock of this product per warehouse (sell side must reserve from one of these).
  const stockByWh = useMemo(() => {
    const m = new Map<string, { name: string; qty: string }>();
    for (const b of inventory.data ?? []) {
      if (b.productSku !== sku) continue;
      const prev = m.get(b.warehouseId);
      m.set(b.warehouseId, { name: b.warehouseName, qty: prev ? addDecimal(prev.qty, b.available) : b.available });
    }
    return m;
  }, [inventory.data, sku]);

  const whOptions = useMemo(() => {
    if (side === 'sell') return [...stockByWh.entries()].filter(([, v]) => !isZero(v.qty)).map(([id, v]) => ({ id, name: v.name }));
    return (warehouses.data ?? []).map((w) => ({ id: w.id, name: w.name }));
  }, [side, stockByWh, warehouses.data]);

  useEffect(() => {
    if (!whOptions.some((w) => w.id === warehouseId)) setWarehouseId(whOptions[0]?.id ?? '');
  }, [whOptions, warehouseId]);

  const qtyN = normalizeQuantity(qty);
  const priceT = parseVsomToTiyin(price);
  const priceValid = priceT !== null && BigInt(priceT) > 0n;
  const valid = qtyN !== null && priceValid && !!warehouseId;

  const mut = useMutation({
    mutationFn: (v: { key: string; body: Parameters<typeof api.placeOrder>[0] }) => api.placeOrder(v.body, v.key),
    retry: retryTransient,
    onSuccess: (o) => {
      setPlaced(o?.order ?? null);
      setQty('');
      setPrice('');
      setTouched(false);
    },
    onSettled: (_d, e) => {
      settle(e ?? undefined);
      qc.invalidateQueries({ queryKey: qk.orders(org) });
      qc.invalidateQueries({ queryKey: qk.book(sku) });
      qc.invalidateQueries({ queryKey: qk.wallets(org) });
      qc.invalidateQueries({ queryKey: ['inventory'] });
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setPlaced(null);
    if (!valid) return;
    const body = { productSku: sku, side, quantity: qtyN!, limitPrice: priceT!, warehouseId };
    mut.mutate({ key: keyFor(JSON.stringify(body)), body });
  };

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <div className="grid grid-cols-2 gap-1 rounded-md bg-cream-200 p-1 dark:bg-charcoal-800" role="radiogroup" aria-label={t('side')}>
        {(['buy', 'sell'] as const).map((s) => (
          <button
            key={s}
            type="button"
            role="radio"
            aria-checked={side === s}
            onClick={() => setSide(s)}
            className={cn(
              'rounded px-3 py-1.5 text-sm font-medium transition-colors',
              side === s
                ? s === 'buy'
                  ? 'bg-forest-700 text-white'
                  : 'bg-clay-600 text-white'
                : 'text-charcoal-600 hover:bg-cream-300 dark:text-charcoal-300 dark:hover:bg-charcoal-700',
            )}
          >
            {t(s)}
          </button>
        ))}
      </div>

      <div>
        <Label htmlFor="o-qty">
          {t('quantity')} ({unitLabel(unit, locale)})
        </Label>
        <Input id="o-qty" inputMode="decimal" autoComplete="off" value={qty} onChange={(e) => setQty(e.target.value)} aria-invalid={touched && !qtyN} />
        {touched && !qtyN && <p className="mt-1 text-[11px] text-clay-600">{t('invalidQty')}</p>}
      </div>

      <div>
        <Label htmlFor="o-price">{t('limitPrice')}</Label>
        <Input id="o-price" inputMode="decimal" autoComplete="off" value={price} onChange={(e) => setPrice(e.target.value)} aria-invalid={touched && !priceValid} />
        {touched && !priceValid ? (
          <p className="mt-1 text-[11px] text-clay-600">{t('invalidPrice')}</p>
        ) : (
          <p className="mt-1 text-[11px] text-charcoal-500">{t('limitHint')}</p>
        )}
      </div>

      <div>
        <Label htmlFor="o-wh">{t('warehouse')}</Label>
        <Select id="o-wh" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} disabled={whOptions.length === 0}>
          {whOptions.length === 0 && <option value="">{warehouses.isPending || inventory.isPending ? '…' : t('noWarehouses')}</option>}
          {whOptions.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </Select>
        <p className="mt-1 text-[11px] text-charcoal-500">
          {side === 'buy'
            ? t('warehouseHintBuy')
            : whOptions.length === 0
              ? t('sellNeedsStock')
              : `${t('warehouseHintSell')} ${t('availableHere', { qty: formatQty(stockByWh.get(warehouseId)?.qty ?? '0', locale, unit) })}`}
        </p>
      </div>

      {valid && (
        <div className="flex items-center justify-between rounded-md bg-cream-100 px-3 py-2 text-xs dark:bg-charcoal-800/60">
          <span className="text-charcoal-600 dark:text-charcoal-300">{t('estimate')}</span>
          <Money value={estimateTiyin(qtyN!, priceT!)} className="font-semibold" />
        </div>
      )}

      <Button type="submit" className={cn('w-full', side === 'sell' && 'bg-clay-600 hover:bg-clay-500 dark:bg-clay-600 dark:text-white')} loading={mut.isPending}>
        {mut.isPending ? t('submitting') : `${t(side)} · ${t('submit')}`}
      </Button>

      {mut.isError && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950 dark:text-red-200" role="alert">
          {errMsg(mut.error)}
          {isApiError(mut.error) && <span className="ml-1 font-mono text-[10px] opacity-70">({mut.error.code})</span>}
        </p>
      )}
      {mut.isSuccess && (
        <p className="rounded-md bg-forest-50 px-3 py-2 text-xs text-forest-800 dark:bg-forest-950 dark:text-forest-200" aria-live="polite">
          {t('placed')}
          {placed?.status && ` · ${t.has(`orderStatus.${placed.status}`) ? t(`orderStatus.${placed.status}`) : placed.status}`}
        </p>
      )}
      <InGameNote />
    </form>
  );
}

function MyOrders() {
  const t = useTranslations('market');
  const locale = useLocale();
  const qc = useQueryClient();
  const errMsg = useErrorMessage();
  const orders = useMyOrders();
  const productName = useProductName();
  const products = useProducts();
  const skuOf = (id: string) => products.data?.find((p) => p.id === id)?.sku ?? null;
  const org = useOrgId();
  const cancelKeys = useRef(new Map<string, string>()); // orderId → Idempotency-Key (reused on retry)
  const [cancelErr, setCancelErr] = useState<string | null>(null);

  const cancel = useMutation({
    mutationFn: (orderId: string) => {
      let key = cancelKeys.current.get(orderId);
      if (!key) {
        key = newIdempotencyKey();
        cancelKeys.current.set(orderId, key);
      }
      return api.cancelOrder(orderId, key);
    },
    retry: retryTransient,
    onMutate: () => setCancelErr(null),
    onError: (e, orderId) => {
      if (!(isApiError(e) && e.retryable)) cancelKeys.current.delete(orderId);
      setCancelErr(errMsg(e));
    },
    onSuccess: (_d, orderId) => cancelKeys.current.delete(orderId),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: qk.orders(org) });
      qc.invalidateQueries({ queryKey: qk.wallets(org) });
      qc.invalidateQueries({ queryKey: ['book'] });
    },
  });

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>{t('myOrders')}</CardTitle>
        </CardHeader>
        {cancelErr && <p className="mx-4 mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950 dark:text-red-200" role="alert">{cancelErr}</p>}
        <QueryView query={orders} isEmpty={(d) => d.orders.length === 0} empty={<EmptyState title={t('noOrders')} />}>
          {(d) => (
            <Table>
              <THead>
                <TR>
                  <TH>{t('product')}</TH>
                  <TH>{t('side')}</TH>
                  <TH className="text-right">{t('price')}</TH>
                  <TH className="text-right">{t('filled')}</TH>
                  <TH>{t('status')}</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {d.orders.map((o) => {
                  const cancellable = o.status === 'open' || o.status === 'partially_filled';
                  return (
                    <TR key={o.id}>
                      <TD>
                        <div className="font-medium">{productName(skuOf(o.productId))}</div>
                        <div className="text-[11px] text-charcoal-500">{formatDateTime(o.createdAt, locale)}</div>
                      </TD>
                      <TD>
                        <Badge tone={o.side === 'buy' ? 'green' : 'red'}>{t(o.side)}</Badge>
                      </TD>
                      <TD className="text-right">
                        <Money value={o.limitPrice ?? null} />
                      </TD>
                      <TD className="num text-right">
                        {formatQty(o.filled, locale)} / {formatQty(o.quantity, locale)}
                      </TD>
                      <TD>
                        <StatusBadge ns="market.orderStatus" status={o.status} tones={ORDER_TONES} />
                      </TD>
                      <TD className="text-right">
                        {cancellable && (
                          <Button
                            size="sm"
                            variant="outline"
                            loading={cancel.isPending && cancel.variables === o.id}
                            onClick={() => {
                              if (window.confirm(t('cancelConfirm'))) cancel.mutate(o.id);
                            }}
                          >
                            {t('cancel')}
                          </Button>
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
        </QueryView>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('trades')}</CardTitle>
        </CardHeader>
        <QueryView query={orders} isEmpty={(d) => d.trades.length === 0} empty={<EmptyState title={t('noTrades')} />}>
          {(d) => (
            <Table>
              <THead>
                <TR>
                  <TH>{t('product')}</TH>
                  <TH className="text-right">{t('quantity')}</TH>
                  <TH className="text-right">{t('price')}</TH>
                  <TH className="text-right">{t('fee')}</TH>
                  <TH>{t('status')}</TH>
                </TR>
              </THead>
              <TBody>
                {d.trades.map((tr) => (
                  <TR key={tr.id}>
                    <TD>
                      <div className="font-medium">{productName(skuOf(tr.productId))}</div>
                      <div className="text-[11px] text-charcoal-500">
                        {org ? `${t(tr.sellerOrgId === org ? 'sell' : 'buy')} · ` : ''}
                        {formatDateTime(tr.createdAt, locale)}
                      </div>
                    </TD>
                    <TD className="num text-right">{formatQty(tr.quantity, locale)}</TD>
                    <TD className="text-right"><Money value={tr.price} /></TD>
                    <TD className="text-right"><Money value={tr.fee ?? null} /></TD>
                    <TD>{tr.status ? <StatusBadge ns="market.tradeStatus" status={tr.status} tones={TRADE_TONES} /> : '—'}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </QueryView>
      </Card>
    </div>
  );
}

export function MarketView() {
  const t = useTranslations('market');
  const locale = useLocale();
  const productName = useProductName();
  const [sku, setSku] = useState<string>(PRODUCTS[0].sku);
  const product = useMemo(() => PRODUCTS.find((p) => p.sku === sku) ?? PRODUCTS[0], [sku]);
  const book = useOrderBook(sku);
  const prices = usePrices(sku);
  const unit = book.data?.unit ?? product.unit;

  return (
    <>
      <PageHeader
        title={t('title')}
        subtitle={t('subtitle')}
        actions={
          <div className="flex items-center gap-2">
            <Label htmlFor="m-sku" className="mb-0 sr-only">{t('product')}</Label>
            <Select id="m-sku" value={sku} onChange={(e) => setSku(e.target.value)} className="w-56 max-w-[60vw]">
              {PRODUCTS.map((p) => (
                <option key={p.sku} value={p.sku}>
                  {productName(p.sku)}
                </option>
              ))}
            </Select>
          </div>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>
              <div>
                <CardTitle>{productName(sku)}</CardTitle>
                <CardDescription>
                  {t('reference')}:{' '}
                  <span className="num font-medium text-charcoal-800 dark:text-charcoal-100">
                    {book.data ? formatTiyin(book.data.reference, locale) : '—'}
                  </span>
                  {book.data && (
                    <span className="ml-3">
                      {t('band')}:{' '}
                      <span className="num">
                        {formatTiyin(book.data.band.low, locale, { unit: false })} – {formatTiyin(book.data.band.high, locale)}
                      </span>
                    </span>
                  )}
                </CardDescription>
              </div>
              <InGameNote />
            </CardHeader>
            <CardContent>
              <QueryView query={prices} rows={6} isEmpty={(d) => d.length === 0} empty={<EmptyState title={t('chartEmpty')} />}>
                {(candles) => <PriceChart candles={candles} unit={unitLabel(unit, locale)} />}
              </QueryView>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('book')}</CardTitle>
            </CardHeader>
            <QueryView
              query={book}
              isEmpty={(d) => d.bids.length === 0 && d.asks.length === 0}
              empty={<EmptyState title={t('noBook')} />}
            >
              {(d) => (
                <div className="grid grid-cols-1 divide-y divide-cream-200 md:grid-cols-2 md:divide-x md:divide-y-0 dark:divide-charcoal-800">
                  <BookSide title={t('bids')} levels={d.bids} side="buy" unit={unit} />
                  <BookSide title={t('asks')} levels={d.asks} side="sell" unit={unit} />
                </div>
              )}
            </QueryView>
          </Card>
        </div>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>{t('newOrder')}</CardTitle>
          </CardHeader>
          <CardContent>
            <OrderForm key={sku} sku={sku} unit={unit} />
          </CardContent>
        </Card>
      </div>

      <MyOrders />
    </>
  );
}
