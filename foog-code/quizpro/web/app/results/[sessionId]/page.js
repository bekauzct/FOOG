'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import clsx from 'clsx';
import { AlertTriangle, Check, Clock, FileSpreadsheet, FileText, HelpCircle, Target, Trophy, Users, X } from 'lucide-react';
import AppShell from '@/components/AppShell';
import { Shape } from '@/components/brand';
import { Bar, Donut } from '@/components/charts';
import { Badge, Button, Card, Modal, PageLoader, useToast } from '@/components/ui';
import { api, download } from '@/lib/api';
import { ANSWER_STYLES, GAME_MODES, fmtDate, label } from '@/lib/constants';

const secs = (ms) => `${(ms / 1000).toFixed(1)} s`;

export default function Report() {
  const { sessionId } = useParams();
  const toast = useToast();
  const [r, setR] = useState(null);
  const [tab, setTab] = useState('players');
  const [player, setPlayer] = useState(null);
  const [busy, setBusy] = useState('');

  useEffect(() => { api(`/sessions/${sessionId}/report`).then((d) => setR(d.report)).catch((e) => toast(e.message, 'error')); }, [sessionId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function exp(kind) {
    setBusy(kind);
    try {
      const name = r.session.title.replace(/[^\p{L}\p{N}\- ]/gu, '').trim().replace(/\s+/g, '_') || 'natijalar';
      await download(`/sessions/${sessionId}/export.${kind}`, `${name}.${kind}`);
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(''); }
  }

  if (!r) return <AppShell title="Natijalar"><PageLoader /></AppShell>;
  const s = r.summary;
  const hardest = s.hardestQuestion !== null ? r.questions[s.hardestQuestion] : null;

  return (
    <AppShell title={r.session.title} subtitle={`${fmtDate(r.session.startedAt)} · ${label(GAME_MODES, r.session.mode)} rejimi · PIN ${r.session.pin}`}>
      <div className="mb-5 flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={() => exp('pdf')} loading={busy === 'pdf'}><FileText className="h-4 w-4 text-red-500" /> PDF yuklab olish</Button>
        <Button variant="outline" onClick={() => exp('xlsx')} loading={busy === 'xlsx'}><FileSpreadsheet className="h-4 w-4 text-green-600" /> Excel yuklab olish</Button>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { icon: Users, l: 'Ishtirokchilar', v: s.players, t: 'bg-indigo-100 text-indigo-600' },
          { icon: HelpCircle, l: 'Savollar', v: s.questions, t: 'bg-violet-100 text-violet-600' },
          { icon: Target, l: 'Oʻrtacha natija', v: `${s.averageAccuracy}%`, t: 'bg-amber-100 text-amber-600' },
          { icon: Trophy, l: 'Gʻolib', v: r.players[0]?.nickname ?? '—', t: 'bg-yellow-100 text-yellow-600' },
        ].map((x) => (
          <Card key={x.l} className="flex items-center gap-4 p-5">
            <div className={clsx('rounded-2xl p-3', x.t)}><x.icon className="h-7 w-7" /></div>
            <div className="min-w-0"><div className="text-sm text-slate-500">{x.l}</div><div className="truncate text-2xl font-extrabold">{x.v}</div></div>
          </Card>
        ))}
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card className="flex flex-col items-center gap-4 p-5 sm:flex-row lg:col-span-2">
          <Donut center={`${s.correctPct}%`} sub="Toʻgʻri" segments={[{ value: s.correctPct, color: '#16a34a' }, { value: s.wrongPct, color: '#ef4444' }, { value: s.unansweredPct, color: '#cbd5e1' }]} />
          <div className="w-full space-y-3">
            <h3 className="font-bold">Javoblar taqsimoti</h3>
            {[['Toʻgʻri javob', s.correctPct, 'bg-green-600'], ['Notoʻgʻri javob', s.wrongPct, 'bg-red-500'], ['Javobsiz', s.unansweredPct, 'bg-slate-300']].map(([l, v, c]) => (
              <div key={l}><div className="mb-1 flex justify-between text-sm"><span className="text-slate-600">{l}</span><b>{v}%</b></div><Bar value={v} color={c} /></div>
            ))}
          </div>
        </Card>
        <Card className="p-5">
          <h3 className="mb-2 flex items-center gap-2 font-bold"><AlertTriangle className="h-5 w-5 text-amber-500" /> Eng qiyin savol</h3>
          {hardest ? (
            <>
              <p className="font-medium">{hardest.index + 1}. {hardest.text}</p>
              <p className="mt-2 text-sm text-slate-500">Faqat <b className="text-red-600">{hardest.accuracy}%</b> toʻgʻri javob berdi. Toʻgʻri javob: <b>{hardest.options[hardest.correctIndex]}</b></p>
              <p className="mt-2 text-xs text-slate-400">Bu mavzuni darsda qayta koʻrib chiqish tavsiya etiladi.</p>
            </>
          ) : <p className="text-sm text-slate-500">Maʼlumot yoʻq</p>}
        </Card>
      </div>

      <div className="mb-4 flex gap-2">
        {[['players', 'Ishtirokchilar'], ['questions', 'Savollar']].map(([v, l]) => (
          <button key={v} onClick={() => setTab(v)} className={clsx('rounded-xl px-4 py-2 text-sm font-semibold', tab === v ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 shadow-card')}>{l}</button>
        ))}
      </div>

      {tab === 'players' ? (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-slate-600"><tr>
              <th className="px-5 py-3">Oʻrin</th><th className="px-3 py-3">Ishtirokchi</th><th className="px-3 py-3">Ball</th><th className="px-3 py-3">Toʻgʻri</th><th className="px-3 py-3">Xato</th><th className="px-3 py-3">Javobsiz</th><th className="px-3 py-3 w-40">Aniqlik</th><th className="px-3 py-3">Oʻrt. vaqt</th>
            </tr></thead>
            <tbody>
              {r.players.map((p) => (
                <tr key={p.id} onClick={() => setPlayer(p)} className="cursor-pointer border-t border-slate-100 hover:bg-brand-50/40">
                  <td className="px-5 py-3 font-extrabold">{p.rank <= 3 ? ['🥇', '🥈', '🥉'][p.rank - 1] : p.rank}</td>
                  <td className="px-3 py-3 font-semibold">{p.nickname}</td>
                  <td className="px-3 py-3 font-bold tabular-nums">{p.score.toLocaleString('ru-RU')}</td>
                  <td className="px-3 py-3 text-green-600">{p.correct}</td>
                  <td className="px-3 py-3 text-red-500">{p.wrong}</td>
                  <td className="px-3 py-3 text-slate-500">{p.unanswered}</td>
                  <td className="px-3 py-3"><div className="flex items-center gap-2"><Bar value={p.accuracy} color={p.accuracy >= 70 ? 'bg-green-500' : p.accuracy >= 40 ? 'bg-amber-500' : 'bg-red-500'} /><span className="w-10 text-right font-semibold">{p.accuracy}%</span></div></td>
                  <td className="px-3 py-3 text-slate-600">{secs(p.avgResponseMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <div className="grid gap-4">
          {r.questions.map((q) => {
            const max = Math.max(1, ...q.distribution);
            return (
              <Card key={q.index} className="p-5">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-100 font-bold text-brand-700">{q.index + 1}</div>
                  <div className="min-w-0 flex-1 font-semibold">{q.text}</div>
                  <Badge color={q.accuracy >= 70 ? 'green' : q.accuracy >= 40 ? 'amber' : 'red'}>{q.accuracy}% toʻgʻri</Badge>
                  <span className="flex items-center gap-1 text-xs text-slate-500"><Clock className="h-3.5 w-3.5" /> {secs(q.avgResponseMs)}</span>
                </div>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {q.options.map((o, i) => (
                    <div key={i} className={clsx('relative overflow-hidden rounded-xl border p-2.5 text-sm', i === q.correctIndex ? 'border-green-400' : 'border-slate-200')}>
                      <div className={clsx('absolute inset-y-0 left-0 opacity-15', ANSWER_STYLES[i].bg)} style={{ width: `${(q.distribution[i] / max) * 100}%` }} />
                      <div className="relative flex items-center gap-2">
                        <span className={clsx('rounded p-1', ANSWER_STYLES[i].bg)}><Shape index={i} className="h-3 w-3" /></span>
                        <span className="flex-1">{o}</span>
                        {i === q.correctIndex && <Check className="h-4 w-4 text-green-600" />}
                        <b>{q.distribution[i]}</b>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-3 text-xs text-slate-500">Toʻgʻri: {q.correct} · Xato: {q.wrong} · Javobsiz: {q.unanswered}{q.explanation && <> · <i>{q.explanation}</i></>}</div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal open={!!player} onClose={() => setPlayer(null)} title={player?.nickname} wide>
        {player && (
          <div className="max-h-[60vh] space-y-2 overflow-y-auto scrollbar-thin">
            <div className="mb-3 text-sm text-slate-500">{player.rank}-oʻrin · {player.score} ball · aniqlik {player.accuracy}%</div>
            {r.questions.map((q) => {
              const a = player.answers.find((x) => x.q === q.index);
              return (
                <div key={q.index} className="flex items-start gap-3 rounded-xl border border-slate-100 p-3 text-sm">
                  <span className={clsx('mt-0.5 rounded-full p-1', !a ? 'bg-slate-200' : a.correct ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600')}>
                    {!a ? <HelpCircle className="h-4 w-4 text-slate-500" /> : a.correct ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                  </span>
                  <div className="flex-1">
                    <div className="font-medium">{q.index + 1}. {q.text}</div>
                    <div className="text-slate-500">
                      {a ? <>Javob: <b>{q.options[a.selected]}</b> · {secs(a.ms)} · +{a.points}</> : 'Javob bermagan'}
                      {(!a || !a.correct) && <> · Toʻgʻri: <b className="text-green-700">{q.options[q.correctIndex]}</b></>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
