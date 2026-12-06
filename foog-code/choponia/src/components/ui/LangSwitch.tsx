'use client';
import { useLocale } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';

const LABELS = { uz: 'Oʻz', ru: 'Ru', en: 'En' } as const;

function Inner({ className }: { className?: string }) {
  const locale = useLocale();
  const pathname = usePathname();
  const sp = useSearchParams();
  const qs = sp.toString();
  return (
    <div className={className} role="group" aria-label="Til / Язык / Language">
      {(Object.keys(LABELS) as (keyof typeof LABELS)[]).map((l) => (
        <Link
          key={l}
          href={qs ? `${pathname}?${qs}` : pathname}
          locale={l}
          aria-current={l === locale ? 'true' : undefined}
          hrefLang={l}
          scroll={false}
        >
          {LABELS[l]}
        </Link>
      ))}
    </div>
  );
}

export function LangSwitch({ className }: { className?: string }) {
  return (
    <Suspense fallback={<div className={className} />}>
      <Inner className={className} />
    </Suspense>
  );
}
