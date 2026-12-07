'use client';
import { useTranslations } from 'next-intl';
import { Badge, type Tone } from '@/components/ui/badge';

/** Localized product name from sku, falling back to the API-provided name or the sku. */
export function useProductName() {
  const t = useTranslations('products');
  return (sku?: string | null, fallback?: string | null) => {
    if (sku && t.has(sku)) return t(sku);
    return fallback || sku || '—';
  };
}

/** Status badge with a localized label (namespace.key) and tone mapping. Unknown statuses show raw. */
export function StatusBadge({ ns, status, tones }: { ns: string; status: string; tones: Record<string, Tone> }) {
  const t = useTranslations(ns);
  return <Badge tone={tones[status] ?? 'neutral'}>{t.has(status) ? t(status) : status}</Badge>;
}
