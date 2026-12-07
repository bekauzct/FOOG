import { cn } from '@/lib/cn';

/**
 * Horizontal status meter (0–100). `invert` = higher is worse (hunger, thirst, stress).
 * Status colour is paired with the numeric label, never colour alone.
 */
export function Meter({ label, value, invert, hint }: { label: string; value: number; invert?: boolean; hint?: string }) {
  const goodness = invert ? 100 - value : value;
  const tone = goodness >= 70 ? 'bg-forest-500' : goodness >= 40 ? 'bg-wheat-400' : 'bg-clay-500';
  const pct = Math.round(value);
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between text-xs">
        <span className="text-charcoal-600 dark:text-charcoal-300">
          {label}
          {hint && <span className="ml-1 text-[10px] text-charcoal-400">({hint})</span>}
        </span>
        <span className="num font-medium text-charcoal-900 dark:text-charcoal-100">{pct}%</span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-cream-200 dark:bg-charcoal-800"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <div className={cn('h-full rounded-full transition-[width]', tone)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </div>
    </div>
  );
}
