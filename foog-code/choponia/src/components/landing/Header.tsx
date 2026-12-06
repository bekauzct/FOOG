'use client';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { LogoText } from '@/components/ui/Logo';
import { LangSwitch } from '@/components/ui/LangSwitch';

export function Header({ loggedIn }: { loggedIn: boolean }) {
  const t = useTranslations('landing');
  const c = useTranslations('common');
  const [open, setOpen] = useState(false);
  const links = [
    ['#features', t('nav1')],
    ['#how', t('nav2')],
    ['#pricing', t('nav3')],
    ['#about', t('nav4')],
    ['#apply', t('nav5')],
  ] as const;
  const close = () => setOpen(false);
  return (
    <header className="hdr">
      <div className="wrap">
        <a className="logo" href="#top" aria-label="Choʻpon AI">
          <LogoText />
        </a>
        <nav className="nav" aria-label="Menu">
          {links.map(([h, l]) => (
            <a key={h} href={h}>
              {l}
            </a>
          ))}
        </nav>
        <LangSwitch className="langs" />
        <Link className="btn btn-ghost login" href={loggedIn ? '/kabinet' : '/kirish'}>
          {loggedIn ? c('cabinet') : c('login')}
        </Link>
        <a className="btn btn-g cta" href="#apply">
          {t('cta')}
        </a>
        <button className="burger" type="button" aria-expanded={open} aria-controls="mnav" aria-label="Menu" onClick={() => setOpen(!open)}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
      </div>
      <nav className={`mnav${open ? ' open' : ''}`} id="mnav">
        {links.map(([h, l]) => (
          <a key={h} href={h} onClick={close}>
            {l}
          </a>
        ))}
        <Link href={loggedIn ? '/kabinet' : '/kirish'} onClick={close}>
          {loggedIn ? c('cabinet') : c('login')}
        </Link>
        <a className="btn btn-g" href="#apply" onClick={close}>
          {t('cta')}
        </a>
      </nav>
    </header>
  );
}
