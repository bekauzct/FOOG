'use client';
import { useState } from 'react';

/** Smooth area line chart rendered as SVG. data: [{ label, value }] */
export function LineChart({ data, height = 220, color = '#2563eb' }) {
  const [hover, setHover] = useState(null);
  const W = 640, H = height, P = { l: 34, r: 12, t: 12, b: 28 };
  const max = Math.max(4, ...data.map((d) => d.value));
  const niceMax = Math.ceil(max / 4) * 4;
  const x = (i) => P.l + (i * (W - P.l - P.r)) / Math.max(data.length - 1, 1);
  const y = (v) => P.t + (1 - v / niceMax) * (H - P.t - P.b);
  const pts = data.map((d, i) => [x(i), y(d.value)]);
  const path = pts.reduce((acc, [px, py], i, arr) => {
    if (i === 0) return `M${px},${py}`;
    const [qx, qy] = arr[i - 1];
    const cx = (qx + px) / 2;
    return `${acc} C${cx},${qy} ${cx},${py} ${px},${py}`;
  }, '');
  const area = `${path} L${x(data.length - 1)},${H - P.b} L${P.l},${H - P.b} Z`;
  const labelEvery = Math.ceil(data.length / 10);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" onMouseLeave={() => setHover(null)}>
      <defs>
        <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".28" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 1, 2, 3, 4].map((i) => {
        const v = (niceMax / 4) * i;
        return (
          <g key={i}>
            <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} stroke="#e2e8f0" strokeDasharray={i ? '3 4' : ''} />
            <text x={P.l - 8} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#64748b">{v}</text>
          </g>
        );
      })}
      {data.map((d, i) => i % labelEvery === 0 && (
        <text key={i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="#64748b">{d.label}</text>
      ))}
      <path d={area} fill="url(#area)" />
      <path d={path} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" />
      {pts.map(([px, py], i) => (
        <g key={i} onMouseEnter={() => setHover(i)}>
          <rect x={px - 12} y={P.t} width="24" height={H - P.t - P.b} fill="transparent" />
          {(data.length <= 31 || hover === i) && <circle cx={px} cy={py} r={hover === i ? 6 : 3.5} fill="white" stroke={color} strokeWidth="2.5" />}
        </g>
      ))}
      {hover !== null && (
        <g>
          <rect x={Math.min(pts[hover][0] - 50, W - 112)} y={Math.max(pts[hover][1] - 46, 0)} width="100" height="36" rx="8" fill="#0f172a" />
          <text x={Math.min(pts[hover][0], W - 62)} y={Math.max(pts[hover][1] - 31, 15)} textAnchor="middle" fontSize="11" fill="#cbd5e1">{data[hover].label}</text>
          <text x={Math.min(pts[hover][0], W - 62)} y={Math.max(pts[hover][1] - 16, 30)} textAnchor="middle" fontSize="12" fontWeight="700" fill="white">{data[hover].value} ishtirokchi</text>
        </g>
      )}
    </svg>
  );
}

/** Donut chart. segments: [{ value, color }] (percentages) */
export function Donut({ segments, size = 160, stroke = 22, center, sub }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const total = segments.reduce((s, x) => s + x.value, 0);
  return (
    <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="shrink-0">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#f1f5f9" strokeWidth={stroke} />
      {total > 0 && segments.map((s, i) => {
        const len = (s.value / 100) * c;
        const el = (
          <circle key={i} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={s.color} strokeWidth={stroke}
            strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: 'stroke-dasharray .8s ease' }} />
        );
        offset += len;
        return el;
      })}
      <text x="50%" y="48%" textAnchor="middle" fontSize={size / 6} fontWeight="800" fill="#0f172a">{center}</text>
      {sub && <text x="50%" y="62%" textAnchor="middle" fontSize={size / 14} fill="#475569">{sub}</text>}
    </svg>
  );
}

/** Horizontal percentage bar. */
export const Bar = ({ value, color = 'bg-brand-600' }) => (
  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
    <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(Math.max(value, 0), 100)}%`, transition: 'width .8s ease' }} />
  </div>
);
