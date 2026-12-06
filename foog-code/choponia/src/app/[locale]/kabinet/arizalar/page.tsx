import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { getUserAndFarm } from '@/lib/auth';
import { db } from '@/lib/db';
import { fmtDate } from '@/lib/calc';
import { prettyPhone } from '@/lib/phone';
import { LeadStatus } from '@/components/cabinet/LeadStatus';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'nav' });
  return { title: t('leads'), robots: { index: false } };
}

export default async function LeadsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { user } = (await getUserAndFarm())!;
  if (user.role !== 'ADMIN') notFound();
  const leads = await db.lead.findMany({ orderBy: { createdAt: 'desc' }, take: 500 });
  const t = await getTranslations('leads');
  return (
    <>
      <div className="cab-title">
        <div style={{ display: 'grid', gap: 6 }}>
          <span className="eyebrow" style={{ fontSize: 12 }}>{leads.length} · {leads.filter((l) => l.status === 'NEW').length} {t('NEW')}</span>
          <h1>{t('title')}</h1>
        </div>
      </div>
      {leads.length === 0 ? (
        <div className="empty">{t('empty')}</div>
      ) : (
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('date')}</th><th>{t('name')}</th><th>{t('phone')}</th><th>{t('region')}</th>
                <th className="num">{t('count')}</th><th>{t('message')}</th><th>{t('status')}</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id}>
                  <td className="mono" style={{ whiteSpace: 'nowrap' }}>{fmtDate(l.createdAt)}</td>
                  <td><strong>{l.name}</strong> <span className="small">· {l.locale}</span></td>
                  <td className="mono" style={{ whiteSpace: 'nowrap' }}><a href={`tel:${l.phone}`}>{prettyPhone(l.phone)}</a></td>
                  <td>{l.region}</td>
                  <td className="num">{l.sheepCount ?? '—'}</td>
                  <td style={{ maxWidth: 280, overflowWrap: 'anywhere' }}>{l.message ?? '—'}</td>
                  <td><LeadStatus id={l.id} status={l.status} labels={{ NEW: t('NEW'), CALLED: t('CALLED'), DONE: t('DONE') }} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
