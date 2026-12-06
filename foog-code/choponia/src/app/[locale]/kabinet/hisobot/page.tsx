import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getUserAndFarm } from '@/lib/auth';
import { farmSummary } from '@/lib/farm';
import { CATEGORIES, CATEGORY_COLORS, fmt, pctLabel, type Category } from '@/lib/calc';
import { BASE_PATH } from '@/lib/site';
import { PrintButton } from '@/components/cabinet/PrintButton';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'nav' });
  return { title: t('report'), robots: { index: false } };
}

export default async function ReportPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { farm } = (await getUserAndFarm())!;
  const { sheep, expenses, totals } = await farmSummary(farm.id);
  const t = await getTranslations('report');
  const tc = await getTranslations('cat');
  const ts = await getTranslations('status');

  // Oylar boʻyicha: har oy × toifa
  const byMonth = new Map<string, Record<Category, number>>();
  const add = (m: string, k: Category, v: number) => {
    if (!byMonth.has(m)) byMonth.set(m, Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>);
    byMonth.get(m)![k] += v;
  };
  for (const s of sheep) add((s.purchasedAt ?? s.createdAt).toISOString().slice(0, 7), 'BUY', s.purchasePrice);
  for (const e of expenses) add(e.date.toISOString().slice(0, 7), e.category as Category, e.amount);
  const months = [...byMonth.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  const maxMonth = Math.max(1, ...months.map(([, v]) => CATEGORIES.reduce((a, c) => a + v[c], 0)));
  const cats = CATEGORIES.filter((k) => totals.sums[k] > 0);

  if (totals.total === 0) {
    return (
      <>
        <div className="cab-title"><h1>{t('title')}</h1></div>
        <div className="empty">{t('noData')}</div>
      </>
    );
  }

  return (
    <>
      <div className="cab-title">
        <div style={{ display: 'grid', gap: 6 }}>
          <span className="eyebrow" style={{ fontSize: 12 }}>{farm.name}</span>
          <h1>{t('title')}</h1>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} className="no-print">
          <a className="btn btn-ghost btn-sm" href={`${BASE_PATH}/api/export`}>{t('export')}</a>
          <PrintButton label={t('print')} />
        </div>
      </div>

      <section className="card">
        <h2>{t('byCategory')}</h2>
        <div className="table-wrap" style={{ borderRadius: 0 }}>
          <table className="tbl">
            <tbody>
              {cats.map((k) => (
                <tr key={k}>
                  <td><span style={{ display: 'inline-block', width: 12, height: 12, borderRadius: 4, background: CATEGORY_COLORS[k].color, marginRight: 8, border: '1px solid #0001' }} aria-hidden="true" />{tc(k)}</td>
                  <td className="num">{pctLabel(totals.sums[k], totals.total)}</td>
                  <td className="num">{fmt(totals.sums[k])}</td>
                </tr>
              ))}
              <tr>
                <td><strong>{t('total')}</strong></td>
                <td className="num" />
                <td className="num"><strong>{fmt(totals.total)}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <h2>{t('byMonth')}</h2>
        <div style={{ display: 'grid', gap: 12 }}>
          {months.map(([m, v]) => {
            const sum = CATEGORIES.reduce((a, c) => a + v[c], 0);
            return (
              <div key={m} style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                  <span className="mono" style={{ fontWeight: 600 }}>{m.slice(5, 7)}.{m.slice(0, 4)}</span>
                  <span className="mono" style={{ fontWeight: 600 }}>{fmt(sum)}</span>
                </div>
                <div style={{ display: 'flex', height: 14, borderRadius: 999, overflow: 'hidden', background: 'var(--w2)', width: `${Math.max(4, (sum / maxMonth) * 100)}%`, gap: 2 }} aria-hidden="true">
                  {CATEGORIES.filter((k) => v[k] > 0).map((k) => (
                    <div key={k} style={{ width: `${(v[k] / sum) * 100}%`, background: CATEGORY_COLORS[k].color }} />
                  ))}
                </div>
                <span className="small">{CATEGORIES.filter((k) => v[k] > 0).map((k) => `${tc(`${k}_s`)}: ${fmt(v[k])}`).join(' · ')}</span>
              </div>
            );
          })}
        </div>
      </section>

      <section className="card">
        <h2>{t('bySheep')}</h2>
        <div className="table-wrap" style={{ borderRadius: 0 }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>{tc('BUY_s')}</th>
                <th className="num">{t('purchase')}</th>
                <th className="num">{t('linked')}</th>
                <th className="num">{t('share')}</th>
                <th className="num">{t('total')}</th>
              </tr>
            </thead>
            <tbody>
              {sheep.map((s) => {
                const c = totals.perSheepCost[s.id];
                return (
                  <tr key={s.id}>
                    <td><strong>{s.name}</strong> <span className="small">· {ts(s.status)}</span></td>
                    <td className="num">{fmt(c.purchase)}</td>
                    <td className="num">{fmt(c.linked)}</td>
                    <td className="num">{fmt(c.share)}</td>
                    <td className="num"><strong>{fmt(c.total)}</strong></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
