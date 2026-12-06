import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

export default async function NotFound() {
  const t = await getTranslations('common');
  return (
    <div className="auth-wrap">
      <div className="auth-card" style={{ textAlign: 'center', justifyItems: 'center' }}>
        <span className="mono" style={{ fontSize: 64, fontWeight: 600, color: 'var(--g)' }}>404</span>
        <h1 style={{ fontSize: 28 }}>{t('notFound')}</h1>
        <p style={{ color: 'var(--ink2)' }}>{t('notFoundText')}</p>
        <Link className="btn btn-g" href="/">{t('home')}</Link>
      </div>
    </div>
  );
}
