'use client';
import { useLocale, useTranslations } from 'next-intl';
import { ArrowDownRight, ArrowUpRight, Gift, Wallet as WalletIcon } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { usePortfolio, useWallets } from '@/lib/queries';
import { formatQty, toBigInt } from '@/lib/format';
import { useProductName } from '@/components/app/labels';
import { POLL_MS } from '@/lib/flags';
import { PageHeader } from '@/components/app/page-header';
import { StatTile } from '@/components/app/stat';
import { Money, InGameNote } from '@/components/app/money';
import { GameClock } from '@/components/app/clock';
import { EmptyState, ErrorState, QueryView } from '@/components/app/states';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export function DashboardView() {
  const t = useTranslations('dashboard');
  const tc = useTranslations('common');
  const locale = useLocale();
  const portfolio = usePortfolio();
  const wallets = useWallets();
  const p = portfolio.data;
  const productName = useProductName();
  const loading = portfolio.isPending;

  return (
    <>
      <PageHeader title={t('title')} subtitle={t('subtitle')} actions={<InGameNote />} />

      {portfolio.isError && !p ? (
        <Card className="mb-4">
          <ErrorState error={portfolio.error} onRetry={() => portfolio.refetch()} />
        </Card>
      ) : (
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <StatTile emphasis label={t('cash')} loading={loading} value={<Money value={p?.cash} />} icon={<WalletIcon className="h-4 w-4" aria-hidden />} sub={<InGameNote />} />
          <StatTile
            label={t('assetsValue')}
            loading={loading}
            value={<Money value={p?.assetsValue} />}
            sub={p ? <span className="text-xs text-charcoal-500">{t('inventoryValue')}: <Money value={p.inventoryValue} /></span> : undefined}
          />
          <StatTile
            label={t('equity')}
            loading={loading}
            value={<Money value={p?.equity} />}
            sub={p ? <span className="text-xs text-charcoal-500">{t('capitalIn')}: <Money value={p.capitalIn} /></span> : undefined}
          />
          <StatTile
            label={t('todayRevenue')}
            loading={loading}
            value={<Money value={p?.todayRevenue} />}
            icon={<ArrowUpRight className="h-4 w-4 text-forest-600" aria-hidden />}
          />
          <StatTile
            label={t('todayExpense')}
            loading={loading}
            value={<Money value={p ? negate(p.todayExpense) : undefined} />}
            icon={<ArrowDownRight className="h-4 w-4 text-clay-500" aria-hidden />}
            sub={p ? <span className="text-xs text-charcoal-500">{t('todayNet')}: <Money value={subTiyin(p.todayRevenue, p.todayExpense)} colored /></span> : undefined}
          />
          <StatTile
            label={t('pnlTotal')}
            loading={loading}
            value={<Money value={p?.pnl} colored />}
            sub={<span className="text-xs text-charcoal-500">{t('pnlTotalHint')}</span>}
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div>
              <CardTitle>{t('assets')}</CardTitle>
              <CardDescription>{tc('updatedEvery', { seconds: Math.round(POLL_MS / 1000) })}</CardDescription>
            </div>
          </CardHeader>
          <QueryView
            query={portfolio}
            isEmpty={(d) => d.assets.length === 0 && d.inventory.length === 0}
            empty={
              <EmptyState title={t('noAssets')} icon={<Gift className="h-6 w-6 text-wheat-500" aria-hidden />}>
                <p className="max-w-sm text-xs text-charcoal-500">{t('starterCtaText')}</p>
                <Link href="/starter-kit">
                  <Button size="sm" className="mt-1">{t('starterCtaButton')}</Button>
                </Link>
              </EmptyState>
            }
          >
            {(d) => (
              <Table>
                <THead>
                  <TR>
                    <TH>{t('asset')}</TH>
                    <TH>{t('kind')}</TH>
                    <TH className="text-right">{t('quantity')}</TH>
                    <TH className="text-right">{t('value')}</TH>
                  </TR>
                </THead>
                <TBody>
                  {d.assets.map((a) => (
                    <TR key={a.batchId}>
                      <TD className="font-medium">{productName(a.breed)}</TD>
                      <TD><Badge tone="amber">{t('kindAnimal')}</Badge></TD>
                      <TD className="num text-right">{formatQty(a.headCount, locale, 'head')}</TD>
                      <TD className="text-right"><Money value={a.marketValue} /></TD>
                    </TR>
                  ))}
                  {d.inventory.map((i) => (
                    <TR key={i.sku}>
                      <TD className="font-medium">{productName(i.sku)}</TD>
                      <TD><Badge>{t('kindInventory')}</Badge></TD>
                      <TD className="num text-right">{formatQty(i.quantity, locale, i.unit)}</TD>
                      <TD className="text-right"><Money value={i.costBasis} /></TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </QueryView>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardContent>
              <GameClock variant="card" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>{t('accountsTitle')}</CardTitle>
            </CardHeader>
            <QueryView query={wallets} rows={2} isEmpty={(d) => d.accounts.length === 0} empty={<EmptyState title={t('noWallets')} />}>
              {(w) => (
                <ul className="divide-y divide-cream-200 dark:divide-charcoal-800">
                  {w.accounts.map((a) => (
                    <li key={a.code} className="flex items-center justify-between px-4 py-3 text-sm">
                      <span className="text-charcoal-600 dark:text-charcoal-300">{t.has(`accounts.${a.code}`) ? t(`accounts.${a.code}`) : a.code}</span>
                      <Money value={a.balance} className={a.code === 'cash' ? 'font-semibold' : ''} />
                    </li>
                  ))}
                </ul>
              )}
            </QueryView>
          </Card>
          <Card className="border-wheat-200 bg-wheat-50 dark:border-wheat-900 dark:bg-wheat-900/20">
            <CardContent className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Gift className="h-4 w-4 text-wheat-600" aria-hidden /> {t('starterCtaTitle')}
              </div>
              <p className="text-xs text-charcoal-600 dark:text-charcoal-300">{t('starterCtaText')}</p>
              <Link href="/starter-kit">
                <Button size="sm" variant="accent">{t('starterCtaButton')}</Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

function negate(v: string): string {
  const n = toBigInt(v);
  return n === null ? v : (-n).toString();
}

function subTiyin(a: string, b: string): string {
  return ((toBigInt(a) ?? 0n) - (toBigInt(b) ?? 0n)).toString();
}
