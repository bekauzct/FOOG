import { notFound } from 'next/navigation';
import { setRequestLocale, getTranslations } from 'next-intl/server';
import { flags } from '@/lib/flags';
import { PageHeader } from '@/components/app/page-header';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/app/states';

export const dynamic = 'force-dynamic';

// Placeholder — hidden unless NEXT_PUBLIC_FEATURE_NOTIFICATIONS=true. Not presented as working.
export default async function NotificationsPage({ params }: { params: Promise<{ locale: string }> }) {
  if (!flags.notifications) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('notifications');
  return (
    <>
      <PageHeader title={t('title')} />
      <Card>
        <EmptyState title={t('soon')} />
      </Card>
    </>
  );
}
