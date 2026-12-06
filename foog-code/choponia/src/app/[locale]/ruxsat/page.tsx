import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { checkAuthorize, type AuthorizeParams } from '@/lib/oauth';
import { prettyPhone } from '@/lib/phone';
import { LogoText } from '@/components/ui/Logo';
import { ConsentButtons } from '@/components/cabinet/ConsentButtons';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'oauth' });
  return { title: t('title'), robots: { index: false } };
}

const KEYS = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'scope', 'resource'] as const;

export default async function ConsentPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const p = Object.fromEntries(KEYS.map((k) => [k, typeof sp[k] === 'string' ? (sp[k] as string) : undefined])) as Partial<AuthorizeParams>;
  const t = await getTranslations('oauth');

  const user = await getUser();
  if (!user) {
    const qs = new URLSearchParams(Object.entries(p).filter(([, v]) => v) as [string, string][]).toString();
    redirect(`/${locale}/kirish?next=${encodeURIComponent(`/${locale}/ruxsat?${qs}`)}`);
  }

  const chk = await checkAuthorize(p);
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <span className="logo"><LogoText /></span>
        {!chk.client || ('redirect' in chk && chk.redirect) ? (
          <div className="status bad" role="alert">{t('invalid', { reason: chk.error ?? '' })}</div>
        ) : (
          <>
            <h1 style={{ fontSize: 28, fontWeight: 800 }}>{t('title')}</h1>
            <p style={{ fontSize: 17 }}>{t('text', { client: chk.client.name })}</p>
            <div className="card card-sand" style={{ gap: 8 }}>
              <strong>{t('can')}</strong>
              <ul style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 6 }}>
                <li>{t('can1')}</li>
                <li>{t('can2')}</li>
                <li>{t('can3')}</li>
              </ul>
            </div>
            <p className="small">{t('as', { phone: prettyPhone(user.phone) })}</p>
            <p className="small mono" style={{ overflowWrap: 'anywhere' }}>{new URL(p.redirect_uri!).origin}</p>
            <ConsentButtons params={p as AuthorizeParams} allow={t('allow')} deny={t('deny')} />
          </>
        )}
      </div>
    </div>
  );
}
