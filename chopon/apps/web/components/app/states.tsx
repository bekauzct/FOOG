'use client';
import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import { isApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

export function useErrorMessage() {
  const t = useTranslations('errors');
  return (error: unknown): string => {
    if (isApiError(error)) {
      if (error.status === 0 || (error.status >= 500 && error.code.startsWith('http_'))) return t('network');
      if (error.status === 401) return t('unauthorized');
      if (error.status === 404 && error.code === 'http_404') return t('notFound');
      return error.message || t('generic');
    }
    return t('generic');
  };
}

export function LoadingState({ rows = 3 }: { rows?: number }) {
  const t = useTranslations('common');
  return (
    <div className="space-y-2 p-4" role="status" aria-live="polite">
      <span className="sr-only">{t('loading')}</span>
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-5 w-full" />
      ))}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const t = useTranslations();
  const msg = useErrorMessage()(error);
  const code = isApiError(error) ? error.code : null;
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-8 text-center" role="alert">
      <AlertTriangle className="h-6 w-6 text-clay-500" aria-hidden />
      <p className="text-sm font-medium">{t('errors.title')}</p>
      <p className="max-w-md text-xs text-charcoal-500 dark:text-charcoal-400">{msg}</p>
      {code && <p className="font-mono text-[10px] text-charcoal-400">{t('errors.trace', { code })}</p>}
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry} className="mt-1">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden /> {t('common.retry')}
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
      {icon ?? <Inbox className="h-6 w-6 text-charcoal-300" aria-hidden />}
      <p className="text-sm text-charcoal-600 dark:text-charcoal-300">{title}</p>
      {children}
    </div>
  );
}

/** Standard loading / error / empty switch for a TanStack query. */
export function QueryView<T>({
  query,
  isEmpty,
  empty,
  rows,
  children,
}: {
  query: { data: T | undefined; isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown; fetchStatus?: string };
  isEmpty?: (d: T) => boolean;
  empty?: ReactNode;
  rows?: number;
  children: (data: T) => ReactNode;
}) {
  if (query.isPending && query.fetchStatus !== 'idle') return <LoadingState rows={rows} />;
  if (query.isError && query.data === undefined) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  if (query.data === undefined) return <LoadingState rows={rows} />;
  if (isEmpty?.(query.data)) return <>{empty}</>;
  return <>{children(query.data)}</>;
}
