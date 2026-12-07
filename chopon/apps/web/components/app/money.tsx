'use client';
import { useLocale, useTranslations } from 'next-intl';
import { formatTiyin, moneySign, type MoneyFormatOpts } from '@/lib/format';
import { cn } from '@/lib/cn';

/** Renders tiyin as VSOM. `colored` tints positive/negative values (always with a sign). */
export function Money({
  value,
  className,
  colored,
  ...opts
}: { value: string | null | undefined; className?: string; colored?: boolean } & MoneyFormatOpts) {
  const locale = useLocale();
  const sign = moneySign(value ?? null);
  const t = useTranslations('common');
  return (
    <span
      className={cn(
        'num whitespace-nowrap',
        colored && sign > 0 && 'text-forest-700 dark:text-forest-300',
        colored && sign < 0 && 'text-clay-600 dark:text-red-300',
        className,
      )}
      title={`${t('inGame')} ${t('vsom')}`}
    >
      {formatTiyin(value, locale, { signed: colored, ...opts })}
    </span>
  );
}

/** Small "o‘yin ichidagi virtual so‘m (VSOM)" hint shown near money figures. */
export function InGameNote({ className }: { className?: string }) {
  const t = useTranslations('common');
  return (
    <span
      className={cn('inline-flex items-center gap-1 text-[11px] text-charcoal-500 dark:text-charcoal-400', className)}
      title={t('inGameHint')}
    >
      <span className="inline-block h-1.5 w-1.5 rounded-full bg-wheat-400" aria-hidden />
      {t('inGame')} {t('vsom')}
    </span>
  );
}
