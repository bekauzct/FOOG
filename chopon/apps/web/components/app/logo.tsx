import { cn } from '@/lib/cn';

/** Cho‘pon AI mark: a shepherd's crook with a sprouting leaf. Original design. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('h-8 w-8', className)} role="img" aria-label="Cho‘pon AI">
      <rect width="32" height="32" rx="8" className="fill-forest-700 dark:fill-forest-600" />
      {/* crook */}
      <path d="M11.5 27V11a5 5 0 0 1 10 0c0 2.1-1.2 3.4-3 3.4" fill="none" stroke="#f7f5ef" strokeWidth="2.4" strokeLinecap="round" />
      {/* leaf */}
      <g transform="translate(0 2.5)">
      <path d="M12.6 22.4c.4-4.6 3.9-7.4 9.6-7.2-.2 5.4-3.6 8.6-9.6 7.2z" fill="#e0bc62" />
      <path d="M13.2 21.9c2-1.9 4.2-3.3 6.8-4.4" fill="none" stroke="#1a4a35" strokeWidth="0.9" strokeLinecap="round" />
      </g>
    </svg>
  );
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      {!compact && (
        <span className="text-[15px] font-semibold tracking-tight text-charcoal-900 dark:text-cream">
          Cho‘pon <span className="text-forest-600 dark:text-forest-300">AI</span>
        </span>
      )}
    </span>
  );
}
