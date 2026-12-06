import Image from 'next/image';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Header } from '@/components/landing/Header';
import { Reveal } from '@/components/landing/Reveal';
import { LeadForm } from '@/components/landing/LeadForm';
import { Footer } from '@/components/landing/Footer';
import { getUser } from '@/lib/auth';
import { BASE_PATH, siteUrl } from '@/lib/site';

const ICONS: Record<string, React.ReactNode> = {
  f1: (<><path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z" /><circle cx="12" cy="9" r="2.5" /></>),
  f2: <path d="M3 12h4l2-5 4 10 2-5h6" />,
  f3: (<><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10 20a2 2 0 0 0 4 0" /></>),
  f4: (<><path d="M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z" /><path d="M8 9h8M8 13h5" /></>),
  f5: (<><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4M16 3v4M9 15l2 2 4-4" /></>),
  f6: (<><path d="M2 20l6-9 4 5 3-4 7 8z" /><circle cx="17" cy="6" r="2" /></>),
};

const DOTS: [string, string, string?][] = [
  ['24%', '30%'], ['32%', '40%', '-2s'], ['40%', '28%', '-4s'], ['28%', '52%', '-1s'],
  ['46%', '46%', '-6s'], ['52%', '34%', '-3s'], ['38%', '58%', '-5s'],
];

export default async function Landing({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('landing');
  const user = await getUser();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'Choʻpon AI',
    url: `${siteUrl()}/${locale}`,
    logo: `${siteUrl()}/brand/logo.svg`,
    contactPoint: { '@type': 'ContactPoint', telephone: '+998712000000', contactType: 'customer service', availableLanguage: ['uz', 'ru', 'en'] },
    sameAs: ['https://t.me/choponai', 'https://instagram.com/choponai'],
  };
  const faq = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
      '@type': 'Question',
      name: t(`q${i}`),
      acceptedAnswer: { '@type': 'Answer', text: t(`a${i}`) },
    })),
  };

  return (
    <div className="landing">
      <a className="skip" href="#top">{(await getTranslations('common'))('skip')}</a>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify([jsonLd, faq]) }} />
      <Header loggedIn={!!user} />
      <main id="top">
        <section className="hero">
          <div className="wrap">
            <div className="txt">
              <span className="eyebrow" style={{ color: 'var(--sig)' }}>{t('h_eye')}</span>
              <h1>{t.rich('h_t', { em: (c) => <em>{c}</em> })}</h1>
              <p className="lead">{t('h_p')}</p>
              <div className="btns">
                <a className="btn btn-sig" href="#apply">{t('h_b1')}</a>
                <a className="btn btn-line" href="#how">{t('h_b2')}</a>
              </div>
              <div className="note"><span>{t('h_n1')}</span><span>{t('h_n2')}</span><span>{t('h_n3')}</span></div>
            </div>
            <div className="stage" aria-hidden="true">
              <div className="map" style={{ backgroundImage: `url(${BASE_PATH}/img/hero-suruv.jpg)` }} />
              <div className="zone" />
              {DOTS.map(([l, tp, d], i) => (
                <i key={i} className="dot" style={{ left: l, top: tp, animationDelay: d }} />
              ))}
              <i className="dot w" style={{ left: '64%', top: '62%' }} />
              <div className="phone">
                <div className="scr">
                  <div className="top"><small>{t('p_hi')}</small><strong>{t('p_n')}</strong><i>{t('p_s')}</i></div>
                  <div className="body">
                    <div className="al bad"><small>{t('p_a1')}</small><strong>{t('p_a1t')}</strong><div className="mini">{t('p_a1b')}</div></div>
                    <div className="al warn"><small>{t('p_a2')}</small><strong>{t('p_a2t')}</strong></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="problem">
          <div className="wrap">
            <div className="head reveal"><span className="eyebrow">{t('pr_e')}</span><h2 className="h2">{t('pr_t')}</h2></div>
            <div className="probs">
              {[1, 2, 3, 4].map((i) => (
                <article key={i} className="prob reveal"><span className="n">0{i}</span><h3>{t(`pr${i}`)}</h3><p>{t(`pr${i}p`)}</p></article>
              ))}
            </div>
          </div>
        </section>

        <section id="features" style={{ background: 'var(--w2)' }}>
          <div className="wrap">
            <div className="head reveal"><span className="eyebrow">{t('f_e')}</span><h2 className="h2">{t('f_t')}</h2><p className="lead">{t('f_p')}</p></div>
            <div className="feats">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <article key={i} className="feat reveal">
                  <div className="ic">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[`f${i}`]}</svg>
                  </div>
                  <h3>{t(`f${i}`)}</h3>
                  <p>{t(`f${i}p`)}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="how" className="how">
          <div className="wrap">
            <div className="head reveal"><span className="eyebrow">{t('hw_e')}</span><h2 className="h2">{t('hw_t')}</h2><p className="lead">{t('hw_p')}</p></div>
            <div className="steps">
              {[1, 2, 3, 4].map((i) => (
                <article key={i} className="step reveal"><h3>{t(`s${i}`)}</h3><p>{t(`s${i}p`)}</p><span className="tag">{t(`s${i}t`)}</span></article>
              ))}
            </div>
          </div>
        </section>

        <section id="eco">
          <div className="wrap">
            <div className="head reveal"><span className="eyebrow">{t('e_e')}</span><h2 className="h2">{t('e_t')}</h2></div>
            <div className="eco">
              <article className="eco-c reveal">
                <Image src={`${BASE_PATH}/img/qurilma.png`} alt={t('e1')} width={800} height={600} sizes="(min-width:960px) 380px, (min-width:640px) 50vw, 100vw" />
                <div className="t"><span>{t('e1e')}</span><h3>{t('e1')}</h3><p>{t('e1p')}</p></div>
              </article>
              <article className="eco-c reveal">
                <div className="app-mini" aria-hidden="true">
                  <div className="phone2"><div><i style={{ background: 'var(--g)' }} /><i style={{ background: 'var(--bad)' }} /><i style={{ background: 'var(--warn)' }} /><i style={{ background: 'var(--w2)' }} /></div></div>
                </div>
                <div className="t"><span>{t('e2e')}</span><h3>{t('e2')}</h3><p>{t('e2p')}</p></div>
              </article>
              <article className="eco-c reveal">
                <Image src={`${BASE_PATH}/img/xarita.jpg`} alt={t('e3')} width={800} height={600} sizes="(min-width:960px) 380px, (min-width:640px) 50vw, 100vw" />
                <div className="t"><span>{t('e3e')}</span><h3>{t('e3')}</h3><p>{t('e3p')}</p></div>
              </article>
            </div>
          </div>
        </section>

        <section className="stats" id="about">
          <div className="wrap">
            <div className="head reveal"><span className="eyebrow">{t('st_e')}</span><h2 className="h2">{t('st_t')}</h2></div>
            <div className="nums">
              <div className="num reveal"><b data-count="12480">12 480</b><span>{t('st1')}</span></div>
              <div className="num reveal"><b data-count="86">86</b><span>{t('st2')}</span></div>
              <div className="num reveal"><b data-count="94" data-suf="%">94%</b><span>{t('st3')}</span></div>
              <div className="num reveal"><b data-count="3" data-pre="×">×3</b><span>{t('st4')}</span></div>
            </div>
            <p className="sample">{t('st_n')}</p>
          </div>
        </section>

        <section id="pricing">
          <div className="wrap">
            <div className="head reveal"><span className="eyebrow">{t('pc_e')}</span><h2 className="h2">{t('pc_t')}</h2><p className="lead">{t('pc_p')}</p></div>
            <div className="plans">
              <article className="plan reveal">
                <h3>{t('pl1')}</h3><p className="who">{t('pl1w')}</p>
                <div className="price"><b>29 000</b><span>{t('per')}</span></div>
                <ul>{['a', 'b', 'c', 'd'].map((k) => <li key={k}>{t(`pl1${k}`)}</li>)}</ul>
                <a className="btn btn-line" style={{ color: 'var(--g)' }} href="#apply">{t('pl_b')}</a>
              </article>
              <article className="plan hl reveal" data-badge={t('badge')}>
                <h3>{t('pl2')}</h3><p className="who">{t('pl2w')}</p>
                <div className="price"><b>24 000</b><span>{t('per')}</span></div>
                <ul>{['a', 'b', 'c', 'd', 'e'].map((k) => <li key={k}>{t(`pl2${k}`)}</li>)}</ul>
                <a className="btn btn-g" href="#apply">{t('pl_b')}</a>
              </article>
              <article className="plan reveal">
                <h3>{t('pl3')}</h3><p className="who">{t('pl3w')}</p>
                <div className="price"><b>{t('pl3p')}</b></div>
                <ul>{['a', 'b', 'c', 'd'].map((k) => <li key={k}>{t(`pl3${k}`)}</li>)}</ul>
                <a className="btn btn-line" style={{ color: 'var(--g)' }} href="#apply">{t('pl3btn')}</a>
              </article>
            </div>
            <div className="custom reveal"><p>{t('cu')}</p><a className="btn btn-g" href="#apply">{t('cu_b')}</a></div>
          </div>
        </section>

        <section className="inv" id="partners">
          <div className="wrap inv-g">
            <div className="inv-l reveal">
              <span className="eyebrow">{t('iv_e')}</span><h2 className="h2">{t('iv_t')}</h2><p className="lead">{t('iv_p')}</p>
              <div><a className="btn btn-sig" href="mailto:invest@chopon.uz">{t('iv_b')}</a></div>
            </div>
            <div className="inv-r">
              {[1, 2, 3].map((i) => (
                <div key={i} className="reveal"><strong>{t(`iv${i}`)}</strong><span>{t(`iv${i}p`)}</span></div>
              ))}
            </div>
          </div>
        </section>

        <section id="faq">
          <div className="wrap">
            <div className="head reveal"><span className="eyebrow">{t('fq_e')}</span><h2 className="h2">{t('fq_t')}</h2></div>
            <div className="faq">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                <details key={i} className="reveal"><summary>{t(`q${i}`)}</summary><p>{t(`a${i}`)}</p></details>
              ))}
            </div>
          </div>
        </section>

        <section id="apply" className="apply">
          <div className="wrap ap-g">
            <div className="ap-side reveal">
              <span className="eyebrow">{t('fm_e')}</span>
              <h2 className="h2">{t('fm_t')}</h2>
              <p className="lead">{t('fm_p')}</p>
              <a className="tg" href="https://t.me/choponai" target="_blank" rel="noopener noreferrer">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="#D9F24A" aria-hidden="true"><path d="M21.9 4.3l-3.2 15.1c-.2 1.1-.9 1.3-1.8.8l-4.9-3.6-2.4 2.3c-.3.3-.5.5-1 .5l.3-5 9.1-8.2c.4-.4-.1-.6-.6-.2L6.2 13 1.4 11.5c-1-.3-1.1-1 .2-1.5L20.5 2.8c.9-.3 1.7.2 1.4 1.5z" /></svg>
                <span>{t('fm_tg')}</span>
              </a>
            </div>
            <LeadForm />
          </div>
        </section>
      </main>
      <Footer />
      <Reveal />
    </div>
  );
}
