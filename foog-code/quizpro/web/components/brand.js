import clsx from 'clsx';
import { ANSWER_STYLES } from '@/lib/constants';

export function LogoMark({ className = 'h-10 w-10', light = false }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <defs>
        <linearGradient id="qpg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2563eb" />
          <stop offset="1" stopColor="#1e3a8a" />
        </linearGradient>
      </defs>
      <circle cx="22" cy="22" r="19" fill={light ? 'white' : 'none'} stroke={light ? 'white' : 'url(#qpg)'} strokeWidth="6" />
      <path d="M33 33 L43 43" stroke={light ? '#facc15' : '#1e3a8a'} strokeWidth="7" strokeLinecap="round" />
      <path d="M17 13 L30 22 L17 31 Z" fill="#ef4444" />
    </svg>
  );
}

export function Logo({ subtitle = true, light = false }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark light={light} />
      <div className="leading-tight">
        <div className={clsx('text-2xl font-extrabold tracking-tight', light ? 'text-white' : 'text-slate-900')}>quizPro</div>
        {subtitle && <div className={clsx('text-xs', light ? 'text-white/80' : 'text-slate-500')}>Interaktiv quiz platforma</div>}
      </div>
    </div>
  );
}

/** Kahoot-style answer shape icon. */
export function Shape({ index, className = 'h-6 w-6' }) {
  const s = ANSWER_STYLES[index].shape;
  return (
    <svg viewBox="0 0 24 24" className={className} fill="white" aria-hidden>
      {s === 'triangle' && <path d="M12 3 L22 20 H2 Z" />}
      {s === 'diamond' && <path d="M12 2 L22 12 L12 22 L2 12 Z" />}
      {s === 'circle' && <circle cx="12" cy="12" r="10" />}
      {s === 'square' && <rect x="3" y="3" width="18" height="18" rx="2" />}
    </svg>
  );
}
