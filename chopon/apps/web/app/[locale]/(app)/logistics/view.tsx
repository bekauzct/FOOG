'use client';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowRight, Check, Truck, X } from 'lucide-react';
import type { Shipment } from '@/lib/api';
import { useProducts, useShipmentDetail, useShipments, useTicksPerDay, useWarehouses } from '@/lib/queries';
import { formatQty, shortId, tickToGameTime, formatDateTime } from '@/lib/format';
import { cn } from '@/lib/cn';
import { PageHeader } from '@/components/app/page-header';
import { Money, InGameNote } from '@/components/app/money';
import { EmptyState, ErrorState, QueryView } from '@/components/app/states';
import { StatusBadge, useProductName } from '@/components/app/labels';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

const STEPS = ['pending', 'in_transit', 'delivered'] as const;
const TONES = { pending: 'neutral', in_transit: 'blue', delivered: 'green', failed: 'red', cancelled: 'neutral' } as const;

function useTickLabel() {
  const tc = useTranslations('clock');
  const tpd = useTicksPerDay();
  return (tick?: string | number | null) => {
    const g = tickToGameTime(tick ?? null, tpd);
    return g ? `${tc('day', { day: g.day })} ${tc('hour', { hour: String(g.hour).padStart(2, '0') })}` : '—';
  };
}

function Timeline({ s }: { s: Shipment }) {
  const t = useTranslations('logistics');
  const failed = s.status === 'failed' || s.status === 'cancelled';
  const current = STEPS.indexOf(s.status as (typeof STEPS)[number]);
  return (
    <ol className="flex items-center gap-1" aria-label={t('timeline')}>
      {STEPS.map((step, i) => {
        const done = !failed && current >= i;
        const active = !failed && current === i;
        return (
          <li key={step} className="flex flex-1 items-center gap-1 last:flex-none">
            <span
              className={cn(
                'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold',
                done ? 'border-forest-600 bg-forest-600 text-white' : 'border-cream-300 bg-white text-charcoal-400 dark:border-charcoal-700 dark:bg-charcoal-900',
                active && step !== 'delivered' && 'ring-2 ring-forest-200 dark:ring-forest-800',
              )}
              aria-current={active ? 'step' : undefined}
              title={t(`status.${step}`)}
            >
              {done ? <Check className="h-3.5 w-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={cn('hidden text-[11px] sm:inline', done ? 'text-charcoal-800 dark:text-charcoal-100' : 'text-charcoal-400')}>
              {t(`status.${step}`)}
            </span>
            {i < STEPS.length - 1 && <span className={cn('mx-1 h-px flex-1', done && current > i ? 'bg-forest-500' : 'bg-cream-300 dark:bg-charcoal-700')} />}
          </li>
        );
      })}
      {failed && (
        <li className="ml-2 flex items-center gap-1 text-[11px] text-clay-600">
          <X className="h-3.5 w-3.5" aria-hidden /> {t(`status.${s.status}`)}
        </li>
      )}
    </ol>
  );
}

function ShipmentDetails({ id }: { id: string }) {
  const t = useTranslations('logistics');
  const locale = useLocale();
  const productName = useProductName();
  const products = useProducts();
  const tickLabel = useTickLabel();
  const q = useShipmentDetail(id, true);
  if (q.isPending) return <p className="mt-2 text-charcoal-400">{t('loadingDetails')}</p>;
  if (q.isError || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const skuOf = (pid: string) => products.data?.find((p) => p.id === pid)?.sku ?? null;
  return (
    <div className="mt-2 grid gap-3 sm:grid-cols-2">
      <div>
        <div className="mb-1 font-medium text-charcoal-600 dark:text-charcoal-300">{t('items')}</div>
        <ul className="space-y-0.5">
          {d.items.map((it, i) => {
            const sku = skuOf(it.productId);
            const unit = products.data?.find((p) => p.id === it.productId)?.unit;
            return (
              <li key={i}>
                {productName(sku)} · <span className="num">{formatQty(it.quantity, locale, unit)}</span>
              </li>
            );
          })}
        </ul>
      </div>
      <div>
        <div className="mb-1 font-medium text-charcoal-600 dark:text-charcoal-300">{t('timeline')}</div>
        {d.events.length === 0 ? (
          <p className="text-charcoal-400">{t('noEvents')}</p>
        ) : (
          <ol className="space-y-1.5 border-l border-cream-300 pl-3 dark:border-charcoal-700">
            {d.events.map((e, i) => (
              <li key={i}>
                <span className="font-medium">{t.has(`status.${e.status}`) ? t(`status.${e.status}`) : e.status}</span>
                <span className="num ml-2 text-charcoal-500">{tickLabel(e.gameTick)}</span>
                {e.note && <span className="ml-2 text-charcoal-500">— {e.note}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function ShipmentCard({ s, whName }: { s: Shipment; whName: (id: string) => string }) {
  const t = useTranslations('logistics');
  const locale = useLocale();
  const tickLabel = useTickLabel();
  const [open, setOpen] = useState(false);
  return (
    <Card>
      <CardHeader>
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-forest-50 text-forest-700 dark:bg-forest-950 dark:text-forest-300">
            <Truck className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <CardTitle className="flex flex-wrap items-center gap-1.5">
              {whName(s.fromWarehouseId)} <ArrowRight className="h-3.5 w-3.5 text-charcoal-400" aria-hidden /> {whName(s.toWarehouseId)}
            </CardTitle>
            <CardDescription className="font-mono">#{shortId(s.id)} · {formatDateTime(s.createdAt, locale)}</CardDescription>
          </div>
        </div>
        <StatusBadge ns="logistics.status" status={s.status} tones={TONES} />
      </CardHeader>
      <CardContent className="space-y-4">
        <Timeline s={s} />
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
          <div>
            <dt className="text-charcoal-500">{t('eta')}</dt>
            <dd className="num font-medium">{s.status === 'delivered' ? tickLabel(s.deliveredTick) : tickLabel(s.etaTick)}</dd>
          </div>
          <div>
            <dt className="text-charcoal-500">{t('distance')}</dt>
            <dd className="num font-medium">{s.distanceKm ? `${formatQty(s.distanceKm, locale)} km` : '—'}</dd>
          </div>
          <div>
            <dt className="text-charcoal-500">{t('cost')}</dt>
            <dd className="font-medium"><Money value={s.cost} /></dd>
          </div>
        </dl>
        <details className="text-xs" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
          <summary className="cursor-pointer text-charcoal-600 dark:text-charcoal-300">{t('items')} · {t('timeline')}</summary>
          {open && <ShipmentDetails id={s.id} />}
        </details>
      </CardContent>
    </Card>
  );
}

export function LogisticsView() {
  const t = useTranslations('logistics');
  const shipments = useShipments();
  const warehouses = useWarehouses();
  const whName = (id: string) => warehouses.data?.find((w) => w.id === id)?.name ?? `#${shortId(id)}`;
  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} actions={<InGameNote />} />
      <QueryView query={shipments} rows={5} isEmpty={(d) => d.length === 0} empty={<Card><EmptyState title={t('empty')} /></Card>}>
        {(list) => (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {list.map((s) => (
              <ShipmentCard key={s.id} s={s} whName={whName} />
            ))}
          </div>
        )}
      </QueryView>
    </>
  );
}
