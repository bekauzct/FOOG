'use client';
// Poyga paneli: har bir ishtirokchi to'p bilan darvoza tomon yuguradi. Har savol natijasidan keyin jonli yangilanadi.
// Peshqadam – Volt rangda. Boshlovchi ekranida 8 ta yo'lak, o'yinchi telefonida top-4 + o'zi.
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Leaderboard, Podium, useCountdown } from './game';

const VOLT = '#C8F53A';

function Runner({ lane, me, leader, compact, running }) {
  const pct = Math.max(0, Math.min(1, lane.progress));
  return (
    <div className={clsx('race-lane relative', compact ? 'h-7' : 'h-10')}>
      <div className="race-turf absolute inset-0 rounded-full" />
      {/* Darvoza */}
      <div className={clsx('absolute right-1 top-1/2 -translate-y-1/2 select-none', compact ? 'text-base' : 'text-xl')} aria-hidden="true">🥅</div>
      {/* Yuguruvchi: chapdan o'ngga (darvoza tomon) */}
      <div
        className="race-runner absolute top-1/2 flex -translate-y-1/2 items-center"
        style={{ left: `calc(${pct} * (100% - ${compact ? 92 : 132}px))`, transition: 'left 1.4s cubic-bezier(.22,.9,.3,1)' }}
      >
        <span
          className={clsx('mr-1 max-w-[7rem] truncate rounded-full px-2 font-bold shadow', compact ? 'py-0 text-[11px]' : 'py-0.5 text-xs sm:text-sm', leader ? 'text-slate-900' : me ? 'bg-white text-slate-900' : 'bg-black/40 text-white')}
          style={leader ? { background: VOLT } : undefined}
        >
          {lane.rank}. {lane.nickname}
        </span>
        <span className={clsx('inline-block select-none', compact ? 'text-lg' : 'text-2xl', running && 'race-run')} style={{ transform: 'scaleX(-1)' }} aria-hidden="true">🏃</span>
        <span className={clsx('inline-block select-none', compact ? 'text-xs' : 'text-sm', running && 'race-ball')} aria-hidden="true">⚽</span>
      </div>
    </div>
  );
}

export function RacePanel({ race, meId, compact = false, className }) {
  // Natija yangilanganda 1.5 s davomida "yugurish" animatsiyasi
  const [running, setRunning] = useState(false);
  const sig = race ? race.lanes.map((l) => `${l.id}:${l.progress}`).join('|') : '';
  const first = useRef(true);
  useEffect(() => {
    if (!sig) return;
    if (first.current) { first.current = false; return; }
    setRunning(true);
    const t = setTimeout(() => setRunning(false), 1500);
    return () => clearTimeout(t);
  }, [sig]);
  if (!race || !race.lanes.length) return null;
  const leaderId = race.lanes.find((l) => l.rank === 1 && l.score > 0)?.id;
  return (
    <div className={clsx('race-panel rounded-2xl bg-black/25 backdrop-blur', compact ? 'space-y-1 p-2' : 'space-y-1.5 p-3', className)} aria-label="Poyga paneli">
      {!compact && (
        <div className="flex items-center justify-between px-1 text-xs font-semibold text-white/80">
          <span>⚽ Poyga · {race.selfPaced ? `${race.finishedCount ?? 0}/${race.total} tugatdi` : `${race.done}/${race.totalQuestions} savol`}</span>
          {race.total > race.lanes.length && <span>{race.total} ishtirokchi</span>}
        </div>
      )}
      {race.lanes.map((l) => <Runner key={l.id} lane={l} me={l.id === meId} leader={l.id === leaderId} compact={compact} running={running} />)}
    </div>
  );
}

/** "Keyingi savol 5 s" – avto-o'tish taymeri (server vaqti bo'yicha) */
export function AutoNext({ socket, at, label = 'Keyingi savol', className }) {
  const ms = useCountdown(socket, at);
  if (!at || ms <= 0) return null;
  return <span className={clsx('inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-sm font-bold text-white', className)}>⏱ {label} {Math.ceil(ms / 1000)} s</span>;
}

/** O'z tezligida: tugatganlar reytingi (1-2-3 o'rinlar) jonli yangilanadi, hali yechayotganlar pastda */
export function LiveStandings({ s, meId, host = false }) {
  if (!s) return null;
  const fin = s.finished.map((r) => ({ ...r, rank: r.place }));
  return (
    <div className="flex w-full flex-col gap-5">
      <div className="text-center text-white">
        <div className="text-sm font-semibold uppercase tracking-wide text-white/75">Jonli natijalar</div>
        <div className="text-lg font-bold">{s.finishedCount} / {s.total} ishtirokchi tugatdi</div>
      </div>
      {fin.length > 0 ? <Podium podium={fin.slice(0, 3)} instant /> : <div className="text-center text-white/80">Hali hech kim tugatmadi…</div>}
      {fin.length > 3 && <div className="mx-auto w-full max-w-xl"><Leaderboard rows={fin.slice(3)} highlightId={meId} compact /></div>}
      {s.running.length > 0 && (
        <div className={clsx('mx-auto w-full rounded-2xl bg-black/20 p-4 text-white', host ? 'max-w-3xl' : 'max-w-xl')}>
          <div className="mb-2 text-sm font-semibold text-white/80">Hali yechmoqda ({s.running.length})</div>
          <div className={clsx('grid gap-2', host && 'sm:grid-cols-2')}>
            {s.running.map((r) => (
              <div key={r.id} className="flex items-center gap-3 text-sm">
                <span className="w-28 truncate font-semibold">{r.nickname}</span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-white/20"><span className="block h-full rounded-full bg-white/80 transition-all duration-700" style={{ width: `${(r.answered / s.totalQuestions) * 100}%` }} /></span>
                <span className="w-12 text-right tabular-nums text-white/80">{r.answered}/{s.totalQuestions}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
