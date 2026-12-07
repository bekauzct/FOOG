import { cn } from '@/lib/cn';

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded bg-cream-200 dark:bg-charcoal-800', className)} aria-hidden />;
}
