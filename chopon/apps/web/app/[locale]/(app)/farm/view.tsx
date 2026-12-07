'use client';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bird, Gift } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { api, qk, type AnimalBatch } from '@/lib/api';
import { useAnimals, useOrgId } from '@/lib/queries';
import { bpToPct, formatQty } from '@/lib/format';
import { PageHeader } from '@/components/app/page-header';
import { Money, InGameNote } from '@/components/app/money';
import { EmptyState, QueryView, useErrorMessage } from '@/components/app/states';
import { StatusBadge } from '@/components/app/labels';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Meter } from '@/components/ui/meter';
import { Switch } from '@/components/ui/form';
import { Button } from '@/components/ui/button';

function BatchCard({ b }: { b: AnimalBatch }) {
  const t = useTranslations('farm');
  const tp = useTranslations('products');
  const locale = useLocale();
  const qc = useQueryClient();
  const org = useOrgId();
  const errMsg = useErrorMessage();
  const [err, setErr] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: (autoFeed: boolean) => api.setFeedingPolicy(b.id, { autoFeed }),
    onMutate: async (autoFeed) => {
      setErr(null);
      await qc.cancelQueries({ queryKey: qk.animals(org) });
      const prev = qc.getQueryData<AnimalBatch[]>(qk.animals(org));
      qc.setQueryData<AnimalBatch[]>(qk.animals(org), (old) => old?.map((x) => (x.id === b.id ? { ...x, autoFeed } : x)));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.animals(org), ctx.prev);
      setErr(errMsg(e));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.animals(org) }),
  });

  const ageDays = b.ageDays ?? null;
  const name = tp.has(b.breed) ? tp(b.breed) : b.breed;
  const alive = b.status === 'alive';

  return (
    <Card>
      <CardHeader>
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-md bg-wheat-100 text-wheat-700 dark:bg-wheat-900/40 dark:text-wheat-300">
            <Bird className="h-5 w-5" aria-hidden />
          </div>
          <div>
            <CardTitle>{name}</CardTitle>
            <CardDescription>
              {t('headCount', { count: formatQty(b.headCount, locale) })}
              {ageDays !== null && ` · ${t('age', { days: ageDays })}`}
            </CardDescription>
          </div>
        </div>
        <StatusBadge ns="farm.status" status={b.status} tones={{ alive: 'green', sold: 'neutral', dead: 'red' }} />
      </CardHeader>
      <CardContent className="space-y-3">
        <Meter label={t('health')} value={bpToPct(b.healthBp)} />
        <Meter label={t('productivity')} value={bpToPct(b.productivityBp)} />
        <Meter label={t('hunger')} value={bpToPct(b.hungerBp)} invert hint={t('lowerIsBetter')} />
        <Meter label={t('thirst')} value={bpToPct(b.thirstBp)} invert hint={t('lowerIsBetter')} />
        {typeof b.stressBp === 'number' && <Meter label={t('stress')} value={bpToPct(b.stressBp)} invert hint={t('lowerIsBetter')} />}

        <div className="flex items-center justify-between gap-3 rounded-md border border-cream-200 px-3 py-2 dark:border-charcoal-800">
          <div>
            <label htmlFor={`af-${b.id}`} className="text-sm font-medium">{t('autoFeed')}</label>
            <p className="text-[11px] text-charcoal-500">{mut.isPending ? t('saving') : t('autoFeedHint')}</p>
          </div>
          <Switch id={`af-${b.id}`} label={t('autoFeed')} checked={b.autoFeed} disabled={!alive || mut.isPending} onCheckedChange={(v) => mut.mutate(v)} />
        </div>
        {err && <p className="text-xs text-clay-600" role="alert">{err}</p>}

        <div className="flex flex-wrap justify-between gap-2 text-xs text-charcoal-500">
          {b.feedKgPerDay && <span>{t('feedPerDay', { qty: formatQty(b.feedKgPerDay, locale, 'kg') })}</span>}
          <span>
            {t('marketValue')}: <Money value={b.marketValue} />
          </span>
          <span>
            {t('purchaseCost')}: <Money value={b.purchaseCost} />
          </span>
        </div>
      </CardContent>
    </Card>
  );
}

export function FarmView() {
  const t = useTranslations('farm');
  const animals = useAnimals();
  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} actions={<InGameNote />} />
      <QueryView
        query={animals}
        rows={6}
        isEmpty={(d) => d.length === 0}
        empty={
          <Card>
            <EmptyState title={t('empty')} icon={<Gift className="h-6 w-6 text-wheat-500" aria-hidden />}>
              <Link href="/starter-kit">
                <Button size="sm">{t('emptyCta')}</Button>
              </Link>
            </EmptyState>
          </Card>
        }
      >
        {(list) => (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {list.map((b) => (
              <BatchCard key={b.id} b={b} />
            ))}
          </div>
        )}
      </QueryView>
    </>
  );
}
