import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getUserAndFarm } from '@/lib/auth';
import { db } from '@/lib/db';
import { siteUrl } from '@/lib/site';
import { fmtDate } from '@/lib/calc';
import { prettyPhone } from '@/lib/phone';
import { SettingsView } from '@/components/cabinet/SettingsView';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'nav' });
  return { title: t('settings'), robots: { index: false } };
}

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { user, farm } = (await getUserAndFarm())!;
  const tokens = await db.apiToken.findMany({
    where: { userId: user.id, revokedAt: null, kind: { in: ['personal', 'oauth_refresh'] } },
    orderBy: { createdAt: 'desc' },
  });
  const clientIds = [...new Set(tokens.map((t) => t.clientId).filter(Boolean))] as string[];
  const clients = await db.oAuthClient.findMany({ where: { id: { in: clientIds } } });
  return (
    <SettingsView
      profile={{ name: user.name ?? '', phone: prettyPhone(user.phone), farmName: farm.name, region: farm.region, locale: user.locale }}
      mcpUrl={`${siteUrl()}/mcp`}
      tokens={tokens
        .filter((t) => t.kind === 'personal')
        .map((t) => ({ id: t.id, name: t.name, prefix: t.prefix, created: fmtDate(t.createdAt), lastUsed: t.lastUsedAt ? fmtDate(t.lastUsedAt) : null }))}
      apps={tokens
        .filter((t) => t.kind === 'oauth_refresh')
        .map((t) => ({ id: t.id, name: clients.find((c) => c.id === t.clientId)?.name ?? t.name, created: fmtDate(t.createdAt), lastUsed: t.lastUsedAt ? fmtDate(t.lastUsedAt) : null }))}
    />
  );
}
