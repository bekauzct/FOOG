'use client';
import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { CATEGORIES, CATEGORY_COLORS, fmt, pctLabel, parseAmount, type Category, type Totals } from '@/lib/calc';
import { addExpenseAction, addSheepAction, deleteExpenseAction, deleteSheepAction, loadSampleAction } from '@/actions/farm';
import { BASE_PATH } from '@/lib/site';

export interface SheepRow { id: string; name: string; age: string; status: string; price: number; cost: number; inPeriod: boolean; date: string }
export interface ExpRow { id: string; category: string; name: string; amount: number; qty: string; date: string; sheepName: string | null }

type Filter = 'all' | Category;

export function ExpensesView(props: {
  sheep: SheepRow[];
  expenses: ExpRow[];
  totals: Totals;
  periodLabel: string;
  period: string;
  periodOptions: { key: string; label: string }[];
  farmName: string;
}) {
  const { sheep, expenses, totals } = props;
  const t = useTranslations('expenses');
  const tc = useTranslations('cat');
  const c = useTranslations('common');
  const router = useRouter();
  const [pending, start] = useTransition();
  const [filter, setFilter] = useState<Filter>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [fCat, setFCat] = useState<Category>('FEED');
  const [fName, setFName] = useState('');
  const [fQty, setFQty] = useState('');
  const [fPrice, setFPrice] = useState('');
  const [fDate, setFDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [fSheep, setFSheep] = useState('');
  const [err, setErr] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2500);
  };

  // Faqat summasi bor toifalar (asosiy uchtasi doim koʻrinadi)
  const shownCats = CATEGORIES.filter((k) => ['BUY', 'FEED', 'MED'].includes(k) || totals.sums[k] > 0);
  const total = totals.total;

  const buyItems = sheep
    .filter((s) => s.inPeriod)
    .map((s) => ({ id: s.id, kind: 'sheep' as const, name: s.name, meta: [s.age, s.date].filter(Boolean).join(' · '), price: s.price }));
  const groups = shownCats
    .filter((k) => filter === 'all' || filter === k)
    .map((k) => {
      const items =
        k === 'BUY'
          ? buyItems
          : expenses
              .filter((e) => e.category === k)
              .map((e) => ({ id: e.id, kind: 'exp' as const, name: e.name, meta: [e.qty, e.date, e.sheepName].filter(Boolean).join(' · '), price: e.amount }));
      return { k, n: CATEGORIES.indexOf(k) + 1, items };
    })
    .filter((g) => g.items.length);

  const activeSheep = sheep.filter((s) => s.status === 'ACTIVE');
  const isEmptyFarm = sheep.length === 0 && expenses.length === 0 && props.period === 'all';

  function remove(kind: 'sheep' | 'exp', id: string) {
    if (!confirm(kind === 'sheep' ? t('removeSheep') : c('confirmDelete'))) return;
    start(async () => {
      const r = kind === 'sheep' ? await deleteSheepAction(id) : await deleteExpenseAction(id);
      if (r.ok) flash(t('deleted'));
      router.refresh();
    });
  }

  function save() {
    const price = parseAmount(fPrice);
    const name = fName.trim();
    if (!name || !price || Number.isNaN(price)) return setErr(true);
    setErr(false);
    start(async () => {
      let r;
      if (fCat === 'BUY') {
        r = await addSheepAction({ name, ageLabel: fQty.trim() || null, purchasePrice: price, purchasedAt: fDate });
      } else {
        const m = fQty.trim().match(/^([\d.,]+)\s*(.*)$/);
        r = await addExpenseAction({
          category: fCat,
          name,
          amount: price,
          quantity: m ? parseFloat(m[1].replace(',', '.')) : null,
          unit: m ? m[2] || null : fQty.trim() || null,
          date: fDate,
          sheepId: fSheep || null,
        });
      }
      if (!r.ok) return setErr(true);
      setFName('');
      setFQty('');
      setFPrice('');
      setFilter('all');
      flash(t('saved'));
      router.refresh();
    });
  }

  const ph = fCat === 'BUY' ? t('phBuy') : fCat === 'FEED' ? t('phFeed') : fCat === 'MED' ? t('phMed') : t('phOther');

  return (
    <>
      <div className="cab-title">
        <div style={{ display: 'grid', gap: 6 }}>
          <span className="eyebrow" style={{ fontSize: 12 }}>{t('eyebrow', { period: props.periodLabel })}</span>
          <h1>{t('title')}</h1>
        </div>
        <button className="btn btn-sig" style={{ minHeight: 52, fontSize: 16 }} onClick={() => { setFormOpen(true); setErr(false); }}>
          <span style={{ fontSize: 22, lineHeight: 1 }} aria-hidden="true">+</span>
          <span>{t('add')}</span>
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} className="no-print">
        <label className="small" htmlFor="period" style={{ fontWeight: 600 }}>{t('period')}:</label>
        <select
          id="period"
          className="input-sm"
          style={{ width: 'auto', minWidth: 180, minHeight: 48 }}
          value={props.period}
          onChange={(e) => router.push(e.target.value === 'all' ? '/kabinet/xarajatlar' : `/kabinet/xarajatlar?p=${e.target.value}`)}
        >
          {props.periodOptions.map((o) => (
            <option key={o.key} value={o.key}>{o.label}</option>
          ))}
        </select>
        <a className="chip" style={{ marginLeft: 'auto' }} href={`${BASE_PATH}/api/export${props.period !== 'all' ? `?p=${props.period}` : ''}`}>
          {t('exportCsv')}
        </a>
      </div>

      <section className="dark-panel" aria-label={t('total')}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,260px),1fr))', gap: 20, alignItems: 'end' }}>
          <div style={{ display: 'grid', gap: 6 }}>
            <span style={{ fontSize: 15, color: '#CFE0D3' }}>{t('total')}</span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <span className="big-num" data-testid="total">{fmt(total)}</span>
              <span style={{ fontSize: 18, color: '#CFE0D3' }}>{c('som')}</span>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,1fr))', gap: 12 }}>
            <div className="kpi"><span>{t('perSheep')}</span><span className="v" data-testid="per-sheep">{fmt(totals.perSheep)}</span></div>
            <div className="kpi"><span>{t('sheepCount')}</span><span className="v">{totals.activeCount} {c('head')}</span></div>
          </div>
        </div>
        <div className="bar" aria-hidden="true">
          {shownCats.map((k) => (
            <div key={k} style={{ width: `${total ? (totals.sums[k] / total) * 100 : 0}%`, background: CATEGORY_COLORS[k].color }} />
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,200px),1fr))', gap: 12 }}>
          {shownCats.map((k) => (
            <button key={k} className="cat-btn" aria-pressed={filter === k} onClick={() => setFilter(filter === k ? 'all' : k)}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 12, height: 12, borderRadius: 4, background: CATEGORY_COLORS[k].color, flex: 'none' }} aria-hidden="true" />
                <span style={{ fontSize: 14, fontWeight: 600 }}>{tc(k)}</span>
                <span className="mono" style={{ marginLeft: 'auto', fontSize: 12, color: '#CFE0D3' }}>{pctLabel(totals.sums[k], total)}</span>
              </div>
              <span className="mono" style={{ fontSize: 20, fontWeight: 600 }}>{fmt(totals.sums[k])}</span>
            </button>
          ))}
        </div>
      </section>

      {isEmptyFarm && (
        <div className="card card-sand" style={{ justifyItems: 'start' }}>
          <button
            className="btn btn-g btn-sm"
            disabled={pending}
            onClick={() => start(async () => { await loadSampleAction(); router.refresh(); })}
          >
            {t('loadSample')}
          </button>
        </div>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
        <section style={{ display: 'grid', gap: 14, flex: '2 1 520px', minWidth: 0, order: formOpen ? 2 : 0 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <h2 style={{ margin: '0 auto 0 0', fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>{t('list')}</h2>
            {(['all', ...shownCats] as Filter[]).map((k) => (
              <button key={k} className="chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>
                {k === 'all' ? t('all') : tc(`${k}_s`)}
              </button>
            ))}
          </div>

          {groups.map((g) => (
            <div className="group" key={g.k}>
              <div className="group-h">
                <span className="group-n" style={{ background: CATEGORY_COLORS[g.k].color, color: CATEGORY_COLORS[g.k].fg }}>{g.n}</span>
                <strong style={{ fontSize: 17 }}>{tc(g.k)}</strong>
                <span className="mono" style={{ marginLeft: 'auto', fontSize: 16, fontWeight: 600 }}>{fmt(totals.sums[g.k])}</span>
              </div>
              {g.items.map((it) => (
                <div className="row" key={it.id}>
                  <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                    <span className="nm">{it.name}</span>
                    <span className="meta">{it.meta || '—'}</span>
                  </div>
                  <span className="mono" style={{ fontSize: 15, fontWeight: 600, whiteSpace: 'nowrap' }}>{fmt(it.price)}</span>
                  <button className="x-btn" title={c('delete')} aria-label={`${c('delete')}: ${it.name}`} disabled={pending} onClick={() => remove(it.kind, it.id)}>×</button>
                </div>
              ))}
            </div>
          ))}
          {groups.length === 0 && <div className="empty">{t('empty')}</div>}
        </section>

        <aside style={{ display: 'grid', gap: 16, flex: '1 1 300px', minWidth: 0, order: 1 }}>
          {formOpen && (
            <form
              className="cab-form"
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}
              noValidate
            >
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <strong style={{ fontSize: 18 }}>{t('newExpense')}</strong>
                <button type="button" className="x-btn" style={{ marginLeft: 'auto', background: 'var(--w)' }} aria-label={c('close')} onClick={() => setFormOpen(false)}>×</button>
              </div>
              <div className="seg" role="group" aria-label={t('newExpense')}>
                {CATEGORIES.map((k) => (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={fCat === k}
                    onClick={() => setFCat(k)}
                    style={{ background: fCat === k ? CATEGORY_COLORS[k].color : '#fff', borderColor: fCat === k ? CATEGORY_COLORS[k].color : 'var(--line)', color: fCat === k ? CATEGORY_COLORS[k].fg : 'var(--ink)' }}
                  >
                    {tc(`${k}_s`)}
                  </button>
                ))}
              </div>
              <label className="field">{t('name')}<input value={fName} onChange={(e) => setFName(e.target.value)} placeholder={ph} aria-invalid={err && !fName.trim()} aria-describedby="exp-err" maxLength={120} /></label>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1.2fr)', gap: 10 }}>
                <label className="field">{fCat === 'BUY' ? t('age') : t('qty')}<input value={fQty} onChange={(e) => setFQty(e.target.value)} placeholder={fCat === 'BUY' ? t('phAge') : t('phQty')} maxLength={40} /></label>
                <label className="field">{t('price')}
                  <input
                    value={fPrice}
                    onChange={(e) => { const d = e.target.value.replace(/\D/g, ''); setFPrice(d ? fmt(+d) : ''); }}
                    inputMode="numeric"
                    placeholder="75 000"
                    className="mono"
                    aria-invalid={err && !parseAmount(fPrice)}
                    aria-describedby="exp-err"
                  />
                </label>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: fCat === 'BUY' ? '1fr' : 'minmax(0,1fr) minmax(0,1fr)', gap: 10 }}>
                <label className="field">{t('date')}<input type="date" value={fDate} onChange={(e) => setFDate(e.target.value)} /></label>
                {fCat !== 'BUY' && (
                  <label className="field">{t('forSheep')}
                    <select value={fSheep} onChange={(e) => setFSheep(e.target.value)}>
                      <option value="">{t('wholeFlock')}</option>
                      {activeSheep.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <button className="btn btn-g" style={{ minHeight: 54, fontSize: 16 }} type="submit" disabled={pending}>{pending ? c('loading') : c('save')}</button>
              {err && <span className="err" id="exp-err" role="alert">{t('err')}</span>}
            </form>
          )}

          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <strong className="card-h">{t('mySheep')}</strong>
              <span className="small" style={{ marginLeft: 'auto' }}>{totals.activeCount} {c('head')}</span>
            </div>
            {activeSheep.length === 0 && <span className="small">{t('noActive')}</span>}
            {activeSheep.map((s) => (
              <div className="sheep-row" key={s.id}>
                <div className="avatar" aria-hidden="true">{s.name[0]?.toUpperCase()}</div>
                <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                  <strong style={{ fontSize: 16 }}>{s.name}</strong>
                  <span className="small">{[s.age, `${fmt(s.price)} ${c('som')}`].filter(Boolean).join(' · ')}</span>
                </div>
                <div style={{ display: 'grid', gap: 2, textAlign: 'right' }}>
                  <span className="mono" style={{ fontSize: 14, fontWeight: 600 }}>{fmt(s.cost)}</span>
                  <span style={{ fontSize: 11, color: 'var(--muted)' }}>{t('totalCost')}</span>
                </div>
              </div>
            ))}
            <span style={{ fontSize: 12, lineHeight: 1.45, color: 'var(--muted)' }}>
              {t('shared', { sum: `${fmt(totals.sharedPerSheep)} ${c('som')}` })}
            </span>
          </div>

          <div className="card card-sand" style={{ gap: 8 }}>
            <strong style={{ fontSize: 16 }}>{t('feedTitle')}</strong>
            <span style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--ink2)' }} data-testid="feed-pct">
              {t('feedText', { sum: fmt(totals.running), pct: totals.feedingPct.toFixed(1) })}
            </span>
          </div>
        </aside>
      </div>
      <div role="status" aria-live="polite" style={{ position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', zIndex: 30 }}>
        {toast && <div className="status ok" style={{ boxShadow: '0 8px 24px rgba(0,0,0,.15)' }}>{toast}</div>}
      </div>
    </>
  );
}
