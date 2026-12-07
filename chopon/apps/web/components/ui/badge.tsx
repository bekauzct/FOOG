import * as React from 'react';
import { cn } from '@/lib/cn';

export type Tone = 'neutral' | 'green' | 'amber' | 'red' | 'blue';

const tones: Record<Tone, string> = {
  neutral: 'bg-cream-200 text-charcoal-700 dark:bg-charcoal-800 dark:text-charcoal-200',
  green: 'bg-forest-100 text-forest-800 dark:bg-forest-900 dark:text-forest-200',
  amber: 'bg-wheat-100 text-wheat-800 dark:bg-wheat-900 dark:text-wheat-200',
  red: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
  blue: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
};

export function Badge({ tone = 'neutral', className, ...props }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium', tones[tone], className)} {...props} />;
}
