import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getUserAndFarm } from '@/lib/auth';
import { farmSummary } from '@/lib/farm';
import { fmt, fmtDate, SHEEP_STATUSES, type Category } from '@/lib/calc';
import { SampleButton } from '@/components/cabinet/SampleButton';
import regions from '@/data/regions.json';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'nav' });
  return { title: t('overview'), robots: { index: false } };
}

const STATUS_STYLE: Record<string, [string, string]> = {
  ACTIVE: ['ok', '✓'],
  SOLD: ['off', '–'],
  DEAD: ['bad', '▲'],
  LOST: ['warn', '◆'],
};

export default async function Overview({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { user, farm } = (await getUserAndFarm())!;
  const { sheep, expenses, totals } = await farmSummary(farm.id);
  const t = await getTranslations('overview');
  const c = await getTranslations('common');
  const ts = await getTranslations('status');
  const tc = await getTranslations('cat');
  const region = regions.find((r) => r.id === farm.region)?.[locale as 'uz'] ?? '';
  const empty = sheep.length === 0 && expenses.length === 0;

  return (
    <>
      <div className="cab-title">
        <div style={{ display: 'grid', gap: 6 }}>
          <span className="eyebrow" style={{ fontSize: 12 }}>{t('eyebrow', { farm: [farm.name, region].filter(Boolean).join(' · ') })}</span>
          <h1>{user.name ? t('hello', { name: user.name }) : t('helloNoName')}</h1>
        </div>
        <Link className="btn btn-sig" style={{ minHeight: 52, fontSize: 16 }} href="/kabinet/xarajatlar">+ {t('addExpense')}</Link>
      </div>

      {!user.name && (
        <div className="status info" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ flex: '1 1 240px' }}>{t('completeProfile')}</span>
          <Link className="btn btn-ink btn-sm" href="/kabinet/sozlamalar">{t('completeBtn')}</Link>
        </div>
      )}

      {empty ? (
        <div className="card" style={{ padding: 28, gap: 14, justifyItems: 'start' }}>
          <h2 style={{ fontSize: 24 }}>{t('emptyTitle')}</h2>
          <p style={{ color: 'var(--ink2)' }}>{t('emptyText')}</p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <SampleButton label={t('loadSample')} />
            <Link className="btn btn-ghost btn-sm" href="/kabinet/qoylar">{t('addSheep')}</Link>
          </div>
        </div>
      ) : (
        <section className="dark-panel">
          <div className="grid-auto">
            <div className="kpi"><span>{t('activeSheep')}</span><span className="v" style={{ fontSize: 28 }}>{totals.activeCount} {c('head')}</span></div>
            <div className="kpi"><span>{t('totalSpent')}</span><span className="v" style={{ fontSize: 28 }}>{fmt(totals.total)}</span></div>
            <div className="kpi"><span>{t('perSheep')}</span><span className="v" style={{ fontSize: 28 }}>{fmt(totals.perSheep)}</span></div>
            <div className="kpi"><span>{t('feedPct')}</span><span className="v" style={{ fontSize: 28 }}>{totals.feedingPct.toFixed(1)}%</span></div>
          </div>
        </section>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
        <section className="card" style={{ flex: '2 1 480px', minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <h2>{t('recent')}</h2>
            <Link href="/kabinet/xarajatlar" style={{ marginLeft: 'auto', fontSize: 15, padding: '12px 0' }}>{t('allExpenses')}</Link>
          </div>
          {expenses.length === 0 && <p className="small">{t('noExpenses')}</p>}
          {expenses.slice(0, 6).map((e) => (
            <div key={e.id} className="row" style={{ padding: '10px 0', gridTemplateColumns: 'minmax(0,1fr) auto' }}>
              <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                <span className="nm">{e.name}</span>
                <span className="meta">{tc(e.category as Category)} · {fmtDate(e.date)}</span>
              </div>
              <span className="mono" style={{ fontWeight: 600 }}>{fmt(e.amount)}</span>
            </div>
          ))}
        </section>

        <aside style={{ display: 'grid', gap: 16, flex: '1 1 280px', minWidth: 0 }}>
          <div className="card">
            <h2>{t('byStatus')}</h2>
            {SHEEP_STATUSES.map((s) => {
              const n = sheep.filter((x) => x.status === s).length;
              const [cls, icon] = STATUS_STYLE[s];
              return (
                <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className={`badge ${cls}`}><span aria-hidden="true">{icon}</span> {ts(s)}</span>
                  <span className="mono" style={{ marginLeft: 'auto', fontWeight: 600 }}>{n}</span>
                </div>
              );
            })}
          </div>
          <div className="card card-sand">
            <h2>{t('quick')}</h2>
            <Link className="btn btn-g btn-sm" href="/kabinet/xarajatlar">{t('addExpense')}</Link>
            <Link className="btn btn-ghost btn-sm" href="/kabinet/qoylar">{t('addSheep')}</Link>
            <Link className="btn btn-ghost btn-sm" href="/kabinet/sozlamalar#mcp">{t('connectAi')}</Link>
          </div>
        </aside>
      </div>
    </>
  );
}
