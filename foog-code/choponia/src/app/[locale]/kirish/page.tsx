import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { getUser } from '@/lib/auth';
import { LoginForm } from '@/components/cabinet/LoginForm';
import { LogoText } from '@/components/ui/Logo';
import { LangSwitch } from '@/components/ui/LangSwitch';
import { BASE_PATH } from '@/lib/site';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'auth' });
  return { title: t('title'), robots: { index: false } };
}

export default async function LoginPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { next } = await searchParams;
  const user = await getUser();
  if (user) {
    // next — basePath siz ichki yoʻl
    redirect(next && next.startsWith('/') && !next.startsWith('//') ? `${next}` : `/${locale}/kabinet`);
  }
  const t = await getTranslations('auth');
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, justifyContent: 'space-between' }}>
          <Link className="logo" href="/"><LogoText /></Link>
          <LangSwitch className="langs" />
        </div>
        <div style={{ display: 'grid', gap: 8 }}>
          <h1 style={{ fontSize: 30, fontWeight: 800 }}>{t('title')}</h1>
          <p style={{ color: 'var(--ink2)', fontSize: 16 }}>{t('subtitle')}</p>
        </div>
        <LoginForm next={next} basePath={BASE_PATH} />
        <p className="consent">
          <Link href="/maxfiylik">{t('terms')}</Link>
        </p>
      </div>
    </div>
  );
}
