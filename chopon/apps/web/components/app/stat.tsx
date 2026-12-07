import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/cn';

export function StatTile({
  label,
  value,
  sub,
  icon,
  loading,
  emphasis,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  loading?: boolean;
  emphasis?: boolean;
}) {
  return (
    <Card className={cn('p-4', emphasis && 'border-forest-200 bg-forest-50 dark:border-forest-800 dark:bg-forest-950')}>
      <div className="flex items-center justify-between text-xs font-medium text-charcoal-500 dark:text-charcoal-400">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-2 text-lg font-semibold tracking-tight text-charcoal-900 sm:text-xl dark:text-cream">
        {loading ? <Skeleton className="h-7 w-32" /> : value}
      </div>
      {sub && <div className="mt-1">{sub}</div>}
    </Card>
  );
}
