'use client';
import { useLocale, useTranslations } from 'next-intl';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { PriceCandle } from '@/lib/api';
import { formatQty, formatTiyin, humanDay, toBigInt } from '@/lib/format';

// Geometry only: tiyin → VSOM float for plotting. Labels/tooltips always format the original string with BigInt.
function plotVsom(tiyin: string): number {
  const n = toBigInt(tiyin);
  return n === null ? 0 : Number(n) / 100;
}

const LINE = '#215d42'; // forest-600
const BAR = '#c08a26'; // wheat-500
const GRID = 'rgba(118,126,131,0.18)';
const AXIS = '#767e83';

interface Row {
  day: string;
  close: number;
  closeRaw: string;
  high: string;
  low: string;
  volume: number;
  volumeRaw: string;
}

function ChartTooltip({ active, payload, kind }: { active?: boolean; payload?: Array<{ payload: Row }>; kind: 'price' | 'volume' }) {
  const locale = useLocale();
  const t = useTranslations('market');
  if (!active || !payload?.length) return null;
  const r = payload[0]!.payload;
  return (
    <div className="rounded-md border border-cream-300 bg-white px-2.5 py-1.5 text-xs shadow-md dark:border-charcoal-700 dark:bg-charcoal-900">
      <div className="mb-0.5 font-medium">{t('day', { day: r.day })}</div>
      {kind === 'price' ? (
        <>
          <div className="num">{formatTiyin(r.closeRaw, locale)}</div>
          <div className="num text-charcoal-500">H {formatTiyin(r.high, locale, { unit: false })} · L {formatTiyin(r.low, locale, { unit: false })}</div>
        </>
      ) : (
        <div className="num">{formatQty(r.volumeRaw, locale)}</div>
      )}
    </div>
  );
}

export function PriceChart({ candles, unit }: { candles: PriceCandle[]; unit?: string }) {
  const t = useTranslations('market');
  const locale = useLocale();
  const rows: Row[] = [...candles]
    .sort((a, b) => {
      const x = toBigInt(a.gameDay as string) ?? 0n;
      const y = toBigInt(b.gameDay as string) ?? 0n;
      return x < y ? -1 : x > y ? 1 : 0;
    })
    .map((c) => ({
      day: humanDay(c.gameDay),
      close: plotVsom(c.close),
      closeRaw: c.close,
      high: c.high,
      low: c.low,
      volume: Number(c.volume) || 0,
      volumeRaw: c.volume,
    }));

  return (
    <div className="space-y-3">
      <figure>
        <figcaption className="mb-1 text-xs font-medium text-charcoal-600 dark:text-charcoal-300">{t('chart')} (VSOM)</figcaption>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="closeFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={LINE} stopOpacity={0.18} />
                  <stop offset="100%" stopColor={LINE} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: AXIS }} tickLine={false} axisLine={false} minTickGap={16} />
              <YAxis
                tick={{ fontSize: 11, fill: AXIS }}
                tickLine={false}
                axisLine={false}
                width={56}
                domain={['auto', 'auto']}
                tickFormatter={(v: number) => new Intl.NumberFormat(locale === 'en' ? 'en-US' : 'ru-RU', { maximumFractionDigits: 0 }).format(v)}
              />
              <Tooltip content={<ChartTooltip kind="price" />} cursor={{ stroke: AXIS, strokeDasharray: '3 3' }} />
              <Area type="monotone" dataKey="close" stroke={LINE} strokeWidth={2} fill="url(#closeFill)" dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: '#fff' }} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </figure>
      <figure>
        <figcaption className="mb-1 text-xs font-medium text-charcoal-600 dark:text-charcoal-300">
          {t('volume')}{unit ? ` (${unit})` : ''}
        </figcaption>
        <div className="h-20 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <XAxis dataKey="day" hide />
              <YAxis hide />
              <Tooltip content={<ChartTooltip kind="volume" />} cursor={{ fill: 'rgba(192,138,38,0.08)' }} />
              <Bar dataKey="volume" fill={BAR} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </figure>
    </div>
  );
}
