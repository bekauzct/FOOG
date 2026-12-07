'use client';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Warehouse as WarehouseIcon } from 'lucide-react';
import { useClock, useInventory, useWarehouses } from '@/lib/queries';
import { formatQty, tickToGameTime, toBigInt, TICKS_PER_DAY } from '@/lib/format';
import { cn } from '@/lib/cn';
import { PageHeader } from '@/components/app/page-header';
import { Money, InGameNote } from '@/components/app/money';
import { EmptyState, QueryView } from '@/components/app/states';
import { useProductName } from '@/components/app/labels';
import { Card, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';

function ExpiryCell({ expiresTick, nowTick, tpd }: { expiresTick?: string | number | null; nowTick: bigint | null; tpd: number }) {
  const t = useTranslations('warehouses');
  const tc = useTranslations('clock');
  const exp = toBigInt(expiresTick as string);
  if (exp === null) return <span className="text-charcoal-400">{t('noExpiry')}</span>;
  const gt = tickToGameTime(exp.toString(), tpd);
  const label = gt ? `${tc('day', { day: gt.day })} ${tc('hour', { hour: String(gt.hour).padStart(2, '0') })}` : '—';
  if (nowTick !== null && exp <= nowTick) return <Badge tone="red">{t('expired')} · {label}</Badge>;
  if (nowTick !== null && exp - nowTick <= BigInt(tpd)) return <Badge tone="amber">{t('expiresSoon')} · {label}</Badge>;
  return <span className="num">{label}</span>;
}

export function WarehousesView() {
  const t = useTranslations('warehouses');
  const locale = useLocale();
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const warehouses = useWarehouses();
  const inventory = useInventory(selected);
  const clock = useClock();
  const nowTick = toBigInt(clock.data?.currentTick);
  const tpd = clock.data?.ticksPerGameDay ?? TICKS_PER_DAY;
  const productName = useProductName();
  const whName = (id: string) => warehouses.data?.find((w) => w.id === id)?.name;

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} actions={<InGameNote />} />

      <QueryView
        query={warehouses}
        rows={2}
        isEmpty={(d) => d.length === 0}
        empty={<Card className="mb-4"><EmptyState title={t('empty')} /></Card>}
      >
        {(list) => (
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <button
              type="button"
              onClick={() => setSelected(undefined)}
              className={cn(
                'rounded-lg border p-3 text-left text-sm transition-colors',
                !selected ? 'border-forest-500 bg-forest-50 dark:bg-forest-950' : 'border-cream-300 bg-white hover:bg-cream-100 dark:border-charcoal-800 dark:bg-charcoal-900',
              )}
              aria-pressed={!selected}
            >
              <div className="font-medium">{t('allWarehouses')}</div>
              <div className="text-xs text-charcoal-500">{list.length}</div>
            </button>
            {list.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => setSelected(w.id)}
                aria-pressed={selected === w.id}
                className={cn(
                  'rounded-lg border p-3 text-left text-sm transition-colors',
                  selected === w.id ? 'border-forest-500 bg-forest-50 dark:bg-forest-950' : 'border-cream-300 bg-white hover:bg-cream-100 dark:border-charcoal-800 dark:bg-charcoal-900',
                )}
              >
                <div className="flex items-center gap-2 font-medium">
                  <WarehouseIcon className="h-4 w-4 text-forest-600" aria-hidden /> {w.name}
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5 text-xs text-charcoal-500">
                  {w.warehouseType && <Badge>{w.warehouseType}</Badge>}
                  {w.storageClass && <Badge tone="blue">{w.storageClass}</Badge>}
                  <Badge tone={w.own ? 'green' : 'amber'}>{w.own ? t('own') : t('hosted')}</Badge>
                </div>
                <div className="mt-1.5 text-xs text-charcoal-500">
                  {t('location')}: {w.locationName} · <span className="num">{t('capacity')}: {formatQty(w.capacity, locale)}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </QueryView>

      <Card>
        <CardHeader>
          <CardTitle>{t('batches')}</CardTitle>
        </CardHeader>
        <QueryView query={inventory} rows={5} isEmpty={(d) => d.length === 0} empty={<EmptyState title={t('batchesEmpty')} />}>
          {(rows) => (
            <Table>
              <THead>
                <TR>
                  <TH>{t('product')}</TH>
                  {!selected && <TH>{t('warehouse')}</TH>}
                  <TH className="text-right">{t('quantity')}</TH>
                  <TH className="text-right">{t('reserved')}</TH>
                  <TH className="text-right">{t('available')}</TH>
                  <TH className="text-right">{t('quality')}</TH>
                  <TH>{t('expires')}</TH>
                  <TH className="text-right">{t('costBasis')}</TH>
                </TR>
              </THead>
              <TBody>
                {rows.map((b) => (
                  <TR key={b.id}>
                    <TD className="font-medium">{productName(b.productSku)}</TD>
                    {!selected && <TD className="text-charcoal-600">{b.warehouseName ?? whName(b.warehouseId) ?? '—'}</TD>}
                    <TD className="num text-right">{formatQty(b.quantity, locale, b.unit)}</TD>
                    <TD className="num text-right text-charcoal-500">{formatQty(b.reserved, locale)}</TD>
                    <TD className="num text-right">{formatQty(b.available, locale)}</TD>
                    <TD className="num text-right">{b.quality ?? '—'}</TD>
                    <TD><ExpiryCell expiresTick={b.expiresTick} nowTick={nowTick} tpd={tpd} /></TD>
                    <TD className="text-right"><Money value={b.costBasis} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </QueryView>
      </Card>
    </>
  );
}
