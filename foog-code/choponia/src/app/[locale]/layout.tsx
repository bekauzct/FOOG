import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider, hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { siteUrl, BASE_PATH } from '@/lib/site';
// Shriftlar oʻz serverimizdan (Google Fonts ga bogʻliq emas — Oʻzbekistonda tez va barqaror)
import '@fontsource/onest/400.css';
import '@fontsource/onest/500.css';
import '@fontsource/onest/600.css';
import '@fontsource/onest/700.css';
import '@fontsource/onest/800.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/600.css';
import '../globals.css';

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export const viewport: Viewport = { themeColor: '#1F4D3A', width: 'device-width', initialScale: 1 };

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'landing' });
  const url = siteUrl();
  return {
    metadataBase: new URL(url + '/'),
    title: { default: t('_title'), template: `%s · ${locale === 'uz' ? 'Choʻpon AI' : locale === 'ru' ? 'Чопон AI' : 'Chopon AI'}` },
    description: t('_desc'),
    icons: { icon: `${BASE_PATH}/brand/logo-mark.svg` },
    alternates: {
      canonical: `${url}/${locale}`,
      languages: { uz: `${url}/uz`, ru: `${url}/ru`, en: `${url}/en`, 'x-default': `${url}/uz` },
    },
    openGraph: {
      type: 'website',
      siteName: 'Choʻpon AI',
      title: t('_title'),
      description: t('_og'),
      url: `${url}/${locale}`,
      locale: t('_loc'),
      images: [{ url: `${url}/img/hero-suruv.jpg`, width: 1200, height: 630 }],
    },
    twitter: { card: 'summary_large_image' },
  };
}

export default async function LocaleLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return (
    <html lang={locale}>
      <body>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
