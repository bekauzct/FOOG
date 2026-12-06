import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { LogoText } from '@/components/ui/Logo';
import { Footer } from '@/components/landing/Footer';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'privacy' });
  return { title: t('title') };
}

export default async function Privacy({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('privacy');
  const c = await getTranslations('common');
  return (
    <>
      <header className="hdr">
        <div className="wrap">
          <Link className="logo" href="/"><LogoText /></Link>
          <Link className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} href="/">{c('home')}</Link>
        </div>
      </header>
      <main className="wrap" style={{ padding: '56px 20px 80px', display: 'grid', gap: 24 }}>
        <h1 className="h2">{t('title')}</h1>
        <div className="prose">
          <p>{t('p1')}</p>
          <p>{t('p2')}</p>
          <p>{t('p3')}</p>
          <p>{t('p4')}</p>
        </div>
      </main>
      <Footer />
    </>
  );
}
