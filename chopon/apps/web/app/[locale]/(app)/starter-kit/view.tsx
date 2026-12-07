'use client';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bird, CheckCircle2, Wheat } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { api, isApiError, type StarterKitResult } from '@/lib/api';
import { useActionKey, retryTransient } from '@/lib/idempotency';
import { formatQty, formatTiyin, shortId } from '@/lib/format';
import { PageHeader } from '@/components/app/page-header';
import { Money, InGameNote } from '@/components/app/money';
import { useErrorMessage } from '@/components/app/states';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

// Reference figures from docs/ECONOMY.md §6 (config v1) — shown as an explanation, labelled as estimates.
// The actual charge is computed server-side and shown from the API response.
const KIT = { hen: '365000', feed: '135000', total: '500000' };
const DAILY = { revenue: '64000', fee: '-1280', feed: '-45000', service: '-6000', net: '11720' };

export function StarterKitView() {
  const t = useTranslations('starter');
  const tc = useTranslations('common');
  const locale = useLocale();
  const qc = useQueryClient();
  const errMsg = useErrorMessage();
  const { keyFor, settle } = useActionKey();
  const [confirming, setConfirming] = useState(false);

  const mut = useMutation<StarterKitResult, unknown, { key: string }>({
    mutationFn: ({ key }) => api.starterKit(key),
    retry: retryTransient, // same variables → same Idempotency-Key
    onSettled: (_d, e) => {
      settle(e ?? undefined);
      if (!e) qc.invalidateQueries();
    },
  });

  const buy = () => {
    setConfirming(false);
    mut.mutate({ key: keyFor('starter-kit') });
  };

  const r = mut.data;

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} actions={<InGameNote />} />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <div>
              <CardTitle>5 000 VSOM</CardTitle>
              <CardDescription>{t('explain')}</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="divide-y divide-cream-200 rounded-md border border-cream-200 text-sm dark:divide-charcoal-800 dark:border-charcoal-800">
              <li className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="flex items-center gap-2"><Bird className="h-4 w-4 text-wheat-600" aria-hidden />{t('hen')}</span>
                <Money value={KIT.hen} />
              </li>
              <li className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="flex items-center gap-2"><Wheat className="h-4 w-4 text-wheat-600" aria-hidden />{t('feed')}</span>
                <Money value={KIT.feed} />
              </li>
              <li className="flex items-center justify-between gap-3 bg-cream-100 px-3 py-2.5 font-semibold dark:bg-charcoal-800/50">
                <span>{t('total')}</span>
                <Money value={KIT.total} />
              </li>
            </ul>
            <p className="text-xs text-charcoal-500">{t('serverPriced')}</p>

            {mut.isSuccess ? null : confirming ? (
              <div className="space-y-3 rounded-md border border-wheat-300 bg-wheat-50 p-3 dark:border-wheat-800 dark:bg-wheat-900/20">
                <p className="text-sm">{t('confirm')}</p>
                <div className="flex gap-2">
                  <Button onClick={buy}>{t('button')}</Button>
                  <Button variant="outline" onClick={() => setConfirming(false)}>
                    {tc('cancel')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="lg" onClick={() => setConfirming(true)} loading={mut.isPending} className="w-full sm:w-auto">
                {mut.isPending ? t('buying') : t('button')}
              </Button>
            )}

            {mut.isError && (
              <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950 dark:text-red-200" role="alert">
                {isApiError(mut.error) && mut.error.code === 'starter_kit_already_claimed' ? t('alreadyClaimed') : errMsg(mut.error)}
              </p>
            )}

            {mut.isSuccess && (
              <div className="space-y-3 rounded-md border border-forest-200 bg-forest-50 p-4 dark:border-forest-800 dark:bg-forest-950" aria-live="polite">
                <div className="flex items-center gap-2 font-semibold text-forest-800 dark:text-forest-200">
                  <CheckCircle2 className="h-5 w-5" aria-hidden /> {t('successTitle')}
                </div>
                <dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                  {r && (
                    <>
                      <Row label={t('resultBonus')} value={formatTiyin(r.bonus, locale)} />
                      <Row label={t('resultAnimal')} value={formatTiyin(r.henPrice, locale)} />
                      <Row label={t('resultFeed')} value={`${formatQty(r.feedQuantity, locale, r.feedUnit)} · ${formatTiyin(r.feedPrice, locale)}`} />
                      <Row label={t('resultCharged')} value={formatTiyin(r.total, locale)} />
                      <Row label={t('resultCash')} value={formatTiyin(r.cash, locale)} />
                      <Row label={t('resultBatch')} value={shortId(r.batchId)} mono />
                    </>
                  )}
                </dl>
                <Link href="/farm">
                  <Button size="sm">{t('goFarm')}</Button>
                </Link>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>{t('dailyTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <dl className="space-y-1.5 text-sm">
              <DailyRow label={t('dailyRevenue')} v={DAILY.revenue} />
              <DailyRow label={t('dailyFee')} v={DAILY.fee} />
              <DailyRow label={t('dailyFeed')} v={DAILY.feed} />
              <DailyRow label={t('dailyService')} v={DAILY.service} />
              <div className="border-t border-cream-200 pt-1.5 font-semibold dark:border-charcoal-800">
                <DailyRow label={t('dailyNet')} v={DAILY.net} />
              </div>
            </dl>
            <p className="flex gap-2 rounded-md bg-wheat-50 p-2.5 text-xs text-wheat-900 dark:bg-wheat-900/20 dark:text-wheat-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {t('warning')}
            </p>
            <InGameNote />
          </CardContent>
        </Card>
      </div>
    </>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-charcoal-600 dark:text-charcoal-300">{label}</dt>
      <dd className={mono ? 'font-mono text-xs' : 'num font-medium'}>{value}</dd>
    </div>
  );
}

function DailyRow({ label, v }: { label: string; v: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-charcoal-600 dark:text-charcoal-300">{label}</dt>
      <dd><Money value={v} colored /></dd>
    </div>
  );
}
