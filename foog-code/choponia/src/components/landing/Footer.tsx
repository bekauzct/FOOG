import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { LogoText } from '@/components/ui/Logo';

export async function Footer() {
  const t = await getTranslations('landing');
  const c = await getTranslations('common');
  return (
    <footer className="ft-main">
      <div className="wrap">
        <div className="horizon" aria-hidden="true" />
        <div className="ft">
          <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
            <Link className="logo" href="/"><LogoText dark /></Link>
            <p>{t('ft_s')}</p>
          </div>
          <div>
            <h4>{t('ft_c')}</h4>
            <ul>
              <li><a href="tel:+998712000000">+998 71 200 00 00</a></li>
              <li><a href="mailto:info@chopon.uz">info@chopon.uz</a></li>
              <li>{t('ft_a')}</li>
            </ul>
          </div>
          <div>
            <h4>{t('ft_so')}</h4>
            <ul>
              <li><a href="https://t.me/choponai" target="_blank" rel="noopener noreferrer">Telegram</a></li>
              <li><a href="https://instagram.com/choponai" target="_blank" rel="noopener noreferrer">Instagram</a></li>
            </ul>
          </div>
          <div>
            <h4>{t('ft_m')}</h4>
            <ul>
              <li><Link href="/#features">{t('nav1')}</Link></li>
              <li><Link href="/#pricing">{t('nav3')}</Link></li>
              <li><Link href="/#partners">{t('ft_inv')}</Link></li>
              <li><Link href="/kabinet">{c('cabinet')}</Link></li>
              <li><Link href="/maxfiylik">{c('privacy')}</Link></li>
            </ul>
          </div>
        </div>
        <div className="copy">
          <span>© {new Date().getFullYear()} Choʻpon AI. {t('ft_r')}</span>
          <span>foog.uz/choponia</span>
        </div>
      </div>
    </footer>
  );
}
