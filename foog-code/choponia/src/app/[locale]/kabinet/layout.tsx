import { setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { getUserAndFarm } from '@/lib/auth';
import { CabHeader } from '@/components/cabinet/CabHeader';

export const dynamic = 'force-dynamic';

export default async function CabinetLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ctx = await getUserAndFarm();
  if (!ctx) redirect(`/${locale}/kirish?next=${encodeURIComponent(`/${locale}/kabinet`)}`);
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <CabHeader isAdmin={ctx.user.role === 'ADMIN'} />
      <main className="cab-main" id="main">{children}</main>
    </div>
  );
}
