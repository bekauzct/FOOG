'use client';
import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { Crown, Flame, Medal, Volume2, VolumeX } from 'lucide-react';
import { msUntil } from '@/lib/socket';
import { isMuted, play, setMuted } from '@/lib/sound';

/** Seconds remaining until a server timestamp, ticking every 100ms. */
export function useCountdown(socket, endsAt, { onTick } = {}) {
  const [ms, setMs] = useState(() => (endsAt ? Math.max(0, msUntil(socket, endsAt)) : 0));
  const last = useRef(null);
  useEffect(() => {
    if (!endsAt) return;
    const tick = () => {
      const left = Math.max(0, msUntil(socket, endsAt));
      setMs(left);
      const s = Math.ceil(left / 1000);
      if (s !== last.current) { last.current = s; onTick?.(s); }
    };
    tick();
    const t = setInterval(tick, 100);
    return () => clearInterval(t);
  }, [socket, endsAt]); // eslint-disable-line react-hooks/exhaustive-deps
  return ms;
}

export function TimerRing({ ms, total, size = 96 }) {
  const secs = Math.ceil(ms / 1000);
  const frac = total ? ms / (total * 1000) : 0;
  const r = size / 2 - 6;
  const c = 2 * Math.PI * r;
  const color = frac > 0.5 ? '#22c55e' : frac > 0.25 ? '#f59e0b' : '#ef4444';
  return (
    <div className={clsx('relative', secs <= 5 && secs > 0 && 'animate-pulse')} style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} className="absolute inset-0">
        <circle cx={size / 2} cy={size / 2} r={r} fill="white" stroke="rgba(255,255,255,.3)" strokeWidth="8" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - frac)} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dashoffset .1s linear, stroke .3s' }} />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-3xl font-extrabold text-slate-900">{secs}</div>
    </div>
  );
}

export function TimerBar({ ms, total }) {
  const frac = total ? ms / (total * 1000) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-white/20">
      <div className={clsx('h-full rounded-full', frac > 0.5 ? 'bg-green-400' : frac > 0.25 ? 'bg-amber-400' : 'bg-red-500')}
        style={{ width: `${frac * 100}%`, transition: 'width .1s linear' }} />
    </div>
  );
}

/** Big 3-2-1 countdown before the first question. */
export function StartCountdown({ socket, startsAt, title }) {
  const ms = useCountdown(socket, startsAt, { onTick: (s) => s > 0 && play('tick') });
  const s = Math.max(1, Math.ceil(ms / 1000));
  return (
    <div className="flex flex-1 flex-col items-center justify-center text-white">
      <div className="mb-6 text-xl font-semibold text-white/80">{title}</div>
      <div key={s} className="flex h-40 w-40 animate-pop items-center justify-center rounded-full bg-white text-7xl font-extrabold text-brand-700 shadow-2xl">{s}</div>
      <div className="mt-6 text-2xl font-bold">Tayyorlaning!</div>
    </div>
  );
}

export function Leaderboard({ rows, highlightId, compact }) {
  return (
    <ol className="space-y-2">
      {rows.map((r, i) => (
        <li key={r.id} className={clsx('flex animate-rise items-center gap-3 rounded-2xl px-4 shadow-lg', compact ? 'py-2' : 'py-3',
          r.id === highlightId ? 'bg-amber-300 text-slate-900' : 'bg-white text-slate-900')} style={{ animationDelay: `${i * 70}ms` }}>
          <span className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-extrabold',
            r.rank === 1 ? 'bg-amber-400' : r.rank === 2 ? 'bg-slate-300' : r.rank === 3 ? 'bg-orange-300' : 'bg-slate-100')}>
            {r.rank}
          </span>
          <span className="min-w-0 flex-1 truncate text-lg font-bold">{r.nickname}</span>
          {r.streak >= 2 && <span className="flex items-center gap-0.5 text-sm font-bold text-orange-500"><Flame className="h-4 w-4" />{r.streak}</span>}
          <span className="text-lg font-extrabold tabular-nums">{r.score.toLocaleString('ru-RU')}</span>
        </li>
      ))}
    </ol>
  );
}

export function Podium({ podium, instant = false }) {
  const order = [podium[1], podium[0], podium[2]];
  const heights = ['h-32', 'h-44', 'h-24'];
  const colors = ['bg-slate-300', 'bg-amber-400', 'bg-orange-300'];
  // instant – jonli yangilanadigan sahifada kechikishsiz (ism darhol ko'rinsin)
  const delays = instant ? [0, 0, 0] : [0.6, 1.2, 0];
  return (
    <div className="flex items-end justify-center gap-3 sm:gap-6">
      {order.map((p, i) => p ? (
        <div key={p.id} className="flex w-28 flex-col items-center sm:w-40" >
          <div className="mb-2 animate-pop text-center text-white" style={{ animationDelay: `${delays[i] + (instant ? 0 : 0.5)}s` }}>
            {p.rank === 1 ? <Crown className="mx-auto h-10 w-10 text-amber-300" /> : <Medal className="mx-auto h-8 w-8 text-white/80" />}
            <div className="max-w-full truncate text-lg font-extrabold sm:text-2xl">{p.nickname}</div>
            <div className="font-semibold text-white/85">{p.score.toLocaleString('ru-RU')}</div>
          </div>
          <div className={clsx('flex w-full origin-bottom animate-grow items-start justify-center rounded-t-2xl pt-3 text-4xl font-extrabold text-slate-900 shadow-2xl', heights[i], colors[i])}
            style={{ animationDelay: `${delays[i]}s` }}>
            {p.rank}
          </div>
        </div>
      ) : <div key={i} className="w-28 sm:w-40" />)}
    </div>
  );
}

/** Lightweight canvas confetti. */
export function Confetti({ active }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!active || !ref.current) return;
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    const resize = () => { canvas.width = innerWidth; canvas.height = innerHeight; };
    resize();
    window.addEventListener('resize', resize);
    const colors = ['#e21b3c', '#1368ce', '#d89e00', '#26890c', '#facc15', '#ffffff'];
    const parts = Array.from({ length: 180 }, () => ({
      x: Math.random() * canvas.width, y: -20 - Math.random() * canvas.height,
      w: 6 + Math.random() * 6, h: 8 + Math.random() * 8, vy: 2 + Math.random() * 3, vx: -1 + Math.random() * 2,
      r: Math.random() * Math.PI, vr: -0.1 + Math.random() * 0.2, c: colors[Math.floor(Math.random() * colors.length)],
    }));
    let raf;
    const start = performance.now();
    const draw = (t) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const fading = t - start > 6000;
      parts.forEach((p) => {
        p.x += p.vx; p.y += p.vy; p.r += p.vr;
        if (p.y > canvas.height + 20 && !fading) { p.y = -20; p.x = Math.random() * canvas.width; }
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      });
      if (t - start < 11000) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, [active]);
  if (!active) return null;
  return <canvas ref={ref} className="pointer-events-none fixed inset-0 z-50" />;
}

export function MuteButton({ className }) {
  const [muted, setM] = useState(false);
  useEffect(() => setM(isMuted()), []);
  return (
    <button onClick={() => { setMuted(!muted); setM(!muted); if (muted) play('click'); }}
      className={clsx('rounded-full bg-white/15 p-2.5 text-white backdrop-blur transition hover:bg-white/25', className)}
      aria-label={muted ? 'Ovozni yoqish' : 'Ovozni oʻchirish'}>
      {muted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
    </button>
  );
}
