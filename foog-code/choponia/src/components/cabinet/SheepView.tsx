'use client';
import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { fmt, parseAmount, SHEEP_STATUSES, type SheepStatusT } from '@/lib/calc';
import { addSheepAction, updateSheepAction, deleteSheepAction } from '@/actions/farm';

interface Row {
  id: string; name: string; tagId: string; ageLabel: string; birthDate: string; purchasePrice: number; purchasedAt: string;
  status: string; note: string; cost: { purchase: number; linked: number; share: number; total: number };
}

const BADGE: Record<string, [string, string]> = { ACTIVE: ['ok', '✓'], SOLD: ['off', '–'], DEAD: ['bad', '▲'], LOST: ['warn', '◆'] };
const EMPTY = { name: '', tagId: '', ageLabel: '', birthDate: '', price: '', purchasedAt: new Date().toISOString().slice(0, 10), status: 'ACTIVE' as SheepStatusT, note: '' };

export function SheepView({ rows, activeCount }: { rows: Row[]; activeCount: number }) {
  const t = useTranslations('sheep');
  const ts = useTranslations('status');
  const te = useTranslations('expenses');
  const c = useTranslations('common');
  const router = useRouter();
  const [pending, start] = useTransition();
  const [q, setQ] = useState('');
  const [st, setSt] = useState<'all' | SheepStatusT>('all');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [f, setF] = useState(EMPTY);
  const [err, setErr] = useState<string | null>(null);

  const list = rows.filter(
    (r) => (st === 'all' || r.status === st) && (!q || r.name.toLowerCase().includes(q.toLowerCase()) || r.tagId.toLowerCase().includes(q.toLowerCase())),
  );

  function openNew() {
    setF(EMPTY);
    setErr(null);
    setEditing('new');
  }
  function openEdit(r: Row) {
    setF({ name: r.name, tagId: r.tagId, ageLabel: r.ageLabel, birthDate: r.birthDate, price: r.purchasePrice ? fmt(r.purchasePrice) : '', purchasedAt: r.purchasedAt, status: r.status as SheepStatusT, note: r.note });
    setErr(null);
    setEditing(r.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function save() {
    if (!f.name.trim()) return setErr(t('nameErr'));
    const price = f.price ? parseAmount(f.price) : 0;
    if (Number.isNaN(price)) return setErr(t('priceErr'));
    const payload = {
      name: f.name.trim(),
      tagId: f.tagId.trim() || null,
      ageLabel: f.ageLabel.trim() || null,
      birthDate: f.birthDate || null,
      purchasePrice: price,
      purchasedAt: f.purchasedAt || null,
      status: f.status,
      note: f.note.trim() || null,
    };
    start(async () => {
      const r = editing === 'new' ? await addSheepAction(payload) : await updateSheepAction(editing!, payload);
      if (!r.ok) return setErr(r.error === 'tag' ? t('tagTaken') : c('error'));
      setEditing(null);
      router.refresh();
    });
  }

  function remove(id: string) {
    if (!confirm(te('removeSheep'))) return;
    start(async () => {
      await deleteSheepAction(id);
      setEditing(null);
      router.refresh();
    });
  }

  return (
    <>
      <div className="cab-title">
        <div style={{ display: 'grid', gap: 6 }}>
          <span className="eyebrow" style={{ fontSize: 12 }}>{activeCount} {c('head')} · {ts('ACTIVE')}</span>
          <h1>{t('title')}</h1>
        </div>
        <button className="btn btn-sig" style={{ minHeight: 52, fontSize: 16 }} onClick={openNew}>+ {t('add')}</button>
      </div>

      {editing && (
        <form className="cab-form" onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <strong style={{ fontSize: 18 }}>{editing === 'new' ? t('newTitle') : t('editTitle')}</strong>
            <button type="button" className="x-btn" style={{ marginLeft: 'auto', background: 'var(--w)' }} aria-label={c('close')} onClick={() => setEditing(null)}>×</button>
          </div>
          <div className="grid-auto" style={{ gap: 10 }}>
            <label className="field">{t('name')} *<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={60} aria-invalid={err === t('nameErr')} aria-describedby="sheep-err" /></label>
            <label className="field">{t('tag')}<input value={f.tagId} onChange={(e) => setF({ ...f, tagId: e.target.value })} placeholder="UZ-SAM-260417" className="mono" maxLength={40} /></label>
            <label className="field">{t('age')}<input value={f.ageLabel} onChange={(e) => setF({ ...f, ageLabel: e.target.value })} placeholder={te('phAge')} maxLength={40} /></label>
            <label className="field">{t('birth')}<input type="date" value={f.birthDate} onChange={(e) => setF({ ...f, birthDate: e.target.value })} /></label>
            <label className="field">{t('price')}<input value={f.price} inputMode="numeric" className="mono" placeholder="6 000 000" onChange={(e) => { const d = e.target.value.replace(/\D/g, ''); setF({ ...f, price: d ? fmt(+d) : '' }); }} /></label>
            <label className="field">{t('purchased')}<input type="date" value={f.purchasedAt} onChange={(e) => setF({ ...f, purchasedAt: e.target.value })} /></label>
            <label className="field">{t('status')}
              <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as SheepStatusT })}>
                {SHEEP_STATUSES.map((s) => <option key={s} value={s}>{ts(s)}</option>)}
              </select>
            </label>
          </div>
          <label className="field">{t('note')}<textarea value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={500} /></label>
          {err && <span className="err" id="sheep-err" role="alert">{err}</span>}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn btn-g btn-sm" type="submit" disabled={pending}>{pending ? c('loading') : c('save')}</button>
            <button className="btn btn-ghost btn-sm" type="button" onClick={() => setEditing(null)}>{c('cancel')}</button>
            {editing !== 'new' && <button className="btn btn-danger btn-sm" type="button" style={{ marginLeft: 'auto' }} disabled={pending} onClick={() => remove(editing)}>{c('delete')}</button>}
          </div>
        </form>
      )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input className="input-sm" style={{ flex: '1 1 240px', maxWidth: 360, minHeight: 48 }} type="search" placeholder={t('search')} aria-label={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
        {(['all', ...SHEEP_STATUSES] as const).map((s) => (
          <button key={s} className="chip" aria-pressed={st === s} onClick={() => setSt(s)}>{s === 'all' ? t('all') : ts(s)}</button>
        ))}
      </div>

      {list.length === 0 ? (
        <div className="empty">{t('empty')}</div>
      ) : (
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('name')}</th>
                <th>{t('status')}</th>
                <th className="num">{t('price')}</th>
                <th className="num">{t('linked')}</th>
                <th className="num">{t('share')}</th>
                <th className="num">{t('costTotal')}</th>
                <th><span className="sr-only">{c('edit')}</span></th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => {
                const [cls, icon] = BADGE[r.status] ?? BADGE.ACTIVE;
                return (
                  <tr key={r.id}>
                    <td>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                        <div className="avatar" aria-hidden="true" style={{ width: 40, height: 40 }}>{r.name[0]?.toUpperCase()}</div>
                        <div style={{ display: 'grid' }}>
                          <strong>{r.name}</strong>
                          <span className="small">{[r.tagId, r.ageLabel].filter(Boolean).join(' · ') || '—'}</span>
                        </div>
                      </div>
                    </td>
                    <td><span className={`badge ${cls}`}><span aria-hidden="true">{icon}</span> {ts(r.status as SheepStatusT)}</span></td>
                    <td className="num">{fmt(r.cost.purchase)}</td>
                    <td className="num">{fmt(r.cost.linked)}</td>
                    <td className="num">{fmt(r.cost.share)}</td>
                    <td className="num" style={{ fontWeight: 700 }}>{fmt(r.cost.total)}</td>
                    <td><button className="chip" onClick={() => openEdit(r)}>{c('edit')}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
