import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getUserAndFarm } from '@/lib/auth';
import { farmSummary } from '@/lib/farm';
import { SheepView } from '@/components/cabinet/SheepView';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'nav' });
  return { title: t('sheep'), robots: { index: false } };
}

export default async function SheepPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { farm } = (await getUserAndFarm())!;
  const { sheep, totals } = await farmSummary(farm.id);
  const rows = sheep.map((s) => ({
    id: s.id,
    name: s.name,
    tagId: s.tagId ?? '',
    ageLabel: s.ageLabel ?? '',
    birthDate: s.birthDate ? s.birthDate.toISOString().slice(0, 10) : '',
    purchasePrice: s.purchasePrice,
    purchasedAt: s.purchasedAt ? s.purchasedAt.toISOString().slice(0, 10) : '',
    status: s.status,
    note: s.note ?? '',
    cost: totals.perSheepCost[s.id] ?? { purchase: s.purchasePrice, linked: 0, share: 0, total: s.purchasePrice },
  }));
  return <SheepView rows={rows} activeCount={totals.activeCount} />;
}
