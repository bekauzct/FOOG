'use client';
import { useLocale, useTranslations } from 'next-intl';
import { useTicksPerDay, useTransactions } from '@/lib/queries';
import { formatDateTime, tickToGameTime } from '@/lib/format';
import { PageHeader } from '@/components/app/page-header';
import { Money, InGameNote } from '@/components/app/money';
import { EmptyState, ErrorState, LoadingState } from '@/components/app/states';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';

export function TransactionsView() {
  const t = useTranslations('tx');
  const tc = useTranslations('clock');
  const locale = useLocale();
  const q = useTransactions();
  const tpd = useTicksPerDay();
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];

  let body;
  if (q.isPending) body = <LoadingState rows={8} />;
  else if (q.isError && !q.data) body = <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  else if (rows.length === 0) body = <EmptyState title={t('empty')} />;
  else
    body = (
      <>
        <Table>
          <THead>
            <TR>
              <TH>{t('time')}</TH>
              <TH>{t('type')}</TH>
              <TH>{t('description')}</TH>
              <TH>{t('reference')}</TH>
              <TH className="text-right">{t('amount')}</TH>
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => {
              const g = tickToGameTime(r.gameTick ?? null, tpd);
              return (
                <TR key={r.id}>
                  <TD>
                    <div className="num">{formatDateTime(r.createdAt, locale)}</div>
                    {g && <div className="num text-[11px] text-charcoal-500">{tc('day', { day: g.day })} {tc('hour', { hour: String(g.hour).padStart(2, '0') })}</div>}
                  </TD>
                  <TD>
                    <Badge>{t.has(`types.${r.txType}`) ? t(`types.${r.txType}`) : r.txType}</Badge>
                  </TD>
                  <TD className="max-w-[320px] truncate whitespace-normal text-charcoal-600 dark:text-charcoal-300">{r.memo ?? '—'}</TD>
                  <TD className="font-mono text-[11px] text-charcoal-500">{r.referenceType ? `${r.referenceType}:${r.referenceId ? r.referenceId.slice(0, 8) : ''}` : '—'}</TD>
                  <TD className="text-right font-medium">
                    <Money value={r.netAmount} colored />
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
        {q.hasNextPage && (
          <div className="border-t border-cream-200 p-3 text-center dark:border-charcoal-800">
            <Button variant="outline" size="sm" onClick={() => q.fetchNextPage()} loading={q.isFetchingNextPage}>
              {t('loadMore')}
            </Button>
          </div>
        )}
      </>
    );

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} actions={<InGameNote />} />
      <Card>{body}</Card>
    </>
  );
}
