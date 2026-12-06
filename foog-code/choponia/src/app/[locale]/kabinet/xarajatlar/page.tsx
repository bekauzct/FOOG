import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getUserAndFarm } from '@/lib/auth';
import { farmSummary } from '@/lib/farm';
import { parsePeriod, fmtDate } from '@/lib/calc';
import { ExpensesView, type ExpRow, type SheepRow } from '@/components/cabinet/ExpensesView';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'nav' });
  return { title: t('expenses'), robots: { index: false } };
}

const MONTHS: Record<string, string[]> = {
  uz: ['YANVAR', 'FEVRAL', 'MART', 'APREL', 'MAY', 'IYUN', 'IYUL', 'AVGUST', 'SENTABR', 'OKTABR', 'NOYABR', 'DEKABR'],
  ru: ['ЯНВАРЬ', 'ФЕВРАЛЬ', 'МАРТ', 'АПРЕЛЬ', 'МАЙ', 'ИЮНЬ', 'ИЮЛЬ', 'АВГУСТ', 'СЕНТЯБРЬ', 'ОКТЯБРЬ', 'НОЯБРЬ', 'ДЕКАБРЬ'],
  en: ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'],
};

export default async function ExpensesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ p?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { p } = await searchParams;
  const ctx = (await getUserAndFarm())!;
  const period = parsePeriod(p);
  const { sheep, expenses, periodSheep, periodExpenses, totals } = await farmSummary(ctx.farm.id, period);
  const t = await getTranslations('expenses');

  // Davr tanlovi uchun: maʼlumot bor oylar va yillar
  const keys = new Set<string>();
  for (const e of expenses) keys.add(e.date.toISOString().slice(0, 7));
  for (const s of sheep) keys.add((s.purchasedAt ?? s.createdAt).toISOString().slice(0, 7));
  const months = [...keys].sort().reverse();
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const mNames = MONTHS[locale] ?? MONTHS.uz;
  const label = (k: string) => (k.length === 4 ? k : `${mNames[+k.slice(5, 7) - 1]} ${k.slice(0, 4)}`);

  const periodLabel =
    period.kind === 'all'
      ? t('asOf', { date: fmtDate(new Date()) })
      : period.kind === 'year'
        ? String(period.year)
        : label(`${period.year}-${String(period.month).padStart(2, '0')}`);

  const inPeriodSheep = new Set(periodSheep.map((s) => s.id));

  const sheepRows: SheepRow[] = sheep.map((s) => ({
    id: s.id,
    name: s.name,
    age: s.ageLabel ?? '',
    status: s.status,
    price: s.purchasePrice,
    cost: totals.perSheepCost[s.id]?.total ?? 0,
    inPeriod: inPeriodSheep.has(s.id),
    date: fmtDate(s.purchasedAt ?? s.createdAt),
  }));
  const expRows: ExpRow[] = periodExpenses.map((e) => ({
    id: e.id,
    category: e.category,
    name: e.name,
    amount: e.amount,
    qty: e.quantity != null ? `${e.quantity} ${e.unit ?? ''}`.trim() : e.unit ?? '',
    date: fmtDate(e.date),
    sheepName: e.sheepId ? sheep.find((s) => s.id === e.sheepId)?.name ?? null : null,
  }));

  return (
    <ExpensesView
      sheep={sheepRows}
      expenses={expRows}
      totals={totals}
      periodLabel={periodLabel}
      period={p ?? 'all'}
      periodOptions={[{ key: 'all', label: t('pAll') }, ...years.map((y) => ({ key: y, label: y })), ...months.map((m) => ({ key: m, label: label(m) }))]}
      farmName={ctx.farm.name}
    />
  );
}
