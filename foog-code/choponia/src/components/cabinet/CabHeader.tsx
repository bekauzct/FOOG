'use client';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { LogoMark } from '@/components/ui/Logo';
import { LangSwitch } from '@/components/ui/LangSwitch';
import { logout } from '@/actions/auth';

export function CabHeader({ isAdmin }: { isAdmin: boolean }) {
  const t = useTranslations('nav');
  const c = useTranslations('common');
  const path = usePathname();
  const items: [string, string][] = [
    ['/kabinet', t('overview')],
    ['/kabinet/xarajatlar', t('expenses')],
    ['/kabinet/qoylar', t('sheep')],
    ['/kabinet/hisobot', t('report')],
    ['/kabinet/sozlamalar', t('settings')],
    ...(isAdmin ? ([['/kabinet/arizalar', t('leads')]] as [string, string][]) : []),
  ];
  return (
    <header className="cab-hdr">
      <div className="in">
        <Link className="logo" href="/" aria-label="Choʻpon AI">
          <LogoMark dark size={28} />
          <span>Choʻpon</span>
          <b>AI</b>
        </Link>
        <nav className="cab-nav" aria-label="Kabinet">
          {items.map(([href, label]) => (
            <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="cab-user">
          <LangSwitch className="lang-mini" />
          <form
            action={async () => {
              await logout();
              window.location.assign(window.location.pathname.replace(/\/kabinet.*$/, '/kirish'));
            }}
          >
            <button type="submit">{c('logout')}</button>
          </form>
        </div>
      </div>
    </header>
  );
}
