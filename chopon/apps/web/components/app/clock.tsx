'use client';
import { useTranslations } from 'next-intl';
import { Clock3, Pause } from 'lucide-react';
import { useClock } from '@/lib/queries';
import { humanDay, tickToGameTime } from '@/lib/format';

export function GameClock({ variant = 'compact' }: { variant?: 'compact' | 'card' }) {
  const t = useTranslations('clock');
  const q = useClock();
  const time = q.data ? tickToGameTime(q.data.currentTick, q.data.ticksPerGameDay) : null;
  const day = q.data ? humanDay(q.data.gameDay) : time?.day;
  const hour = time?.hour;

  if (variant === 'card') {
    return (
      <div className="flex items-center gap-3">
        <Clock3 className="h-5 w-5 text-forest-600" aria-hidden />
        {q.isError || (!q.isPending && !time) ? (
          <span className="text-sm text-charcoal-500">{t('unavailable')}</span>
        ) : q.isPending ? (
          <span className="text-sm text-charcoal-400">…</span>
        ) : (
          <div>
            <div className="num text-lg font-semibold">
              {t('day', { day: day ?? '—' })} · {t('hour', { hour: String(hour ?? 0).padStart(2, '0') })}
            </div>
            <div className="num text-xs text-charcoal-500">
              {t('tick', { tick: String(q.data?.currentTick ?? '') })}
              {q.data?.season ? ` · ${t.has(`seasons.${q.data.season}`) ? t(`seasons.${q.data.season}`) : q.data.season}` : ''}
              {q.data?.paused ? ` · ${t('paused')}` : ''}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className="hidden items-center gap-1.5 rounded-md border border-cream-300 bg-white px-2.5 py-1 text-xs sm:flex dark:border-charcoal-700 dark:bg-charcoal-900"
      title={t('title')}
    >
      {q.data?.paused ? <Pause className="h-3.5 w-3.5 text-wheat-600" aria-hidden /> : <Clock3 className="h-3.5 w-3.5 text-forest-600" aria-hidden />}
      {time ? (
        <span className="num font-medium">
          {t('day', { day: day ?? '—' })} · {t('hour', { hour: String(hour ?? 0).padStart(2, '0') })}
        </span>
      ) : (
        <span className="text-charcoal-400">{q.isError ? t('unavailable') : '…'}</span>
      )}
    </div>
  );
}
