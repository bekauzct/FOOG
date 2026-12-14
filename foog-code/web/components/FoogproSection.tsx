'use client';
// foogpro – mahalla futboli o‘yini. Alohida ilova (nginx: /foogpro/), shuning uchun oddiy <a>.
// Rasmlar /landing/ da: /foogpro/ yo‘li nginx orqali o‘yin serveriga ketadi.
// APK versiyasi /foogpro/apk.json dan, o‘yinchilar soni /foogpro/api/health dan olinadi.
import { useEffect, useState } from 'react';
import { Icon } from './ui';
import { useT } from '@/lib/i18n';

export const FOOGPRO_URL = '/foogpro/';
const APK_URL = '/foogpro/foogpro.apk';
type Apk = { versionCode: number; versionName: string; size: number; date?: string };

const FEATURES = [
  ['map', 'Mahalla xaritasi va hikoya', 'O‘yinchingizni yarating, tasodifiy mahallaga tushing. Onangiz, Jasur, Rustam aka – har kim bilan gaplashing, topshiriqlarni bajaring.'],
  ['target', 'Mashqlar', 'Konuslar orasidan dribling, devorga pas, penalti. Har mashq tezlik, zarba, pas va driblingni oshiradi.'],
  ['sports_soccer', 'Ko‘cha o‘yinlari', '3×3 o‘yinlar va «har kim o‘z darvozasi»: 2 ta gol o‘tkazgan chiqib ketadi. G‘alaba – 8 000 so‘m va obro‘.'],
  ['trophy', 'Battle arena', 'Jonglyor battle: g‘olib ikkala ochkoni oladi. 8 kishilik turnir chempioniga +8 000 so‘m va +3 obro‘.'],
  ['groups', 'Mahallalar', 'Har mahallada 10 kishigacha. Taklif qiling, boshqa mahallaga ko‘ching yoki butun mahallani sotib oling.'],
  ['person_add', 'Do‘stlar bilan', 'Havolangiz orqali kelgan do‘stingiz joy bo‘lsa mahallangizga tushadi, ikkalangiz ham +5 000 so‘m olasiz. Takliflar haqida telefonga xabar keladi.'],
] as const;

export default function FoogproSection() {
  const t = useT();
  const [apk, setApk] = useState<Apk | null>(null);
  const [players, setPlayers] = useState<number | null>(null);
  const [ios, setIos] = useState(false);
  useEffect(() => {
    setIos(/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
    fetch('/foogpro/apk.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j: Apk | null) => { if (j?.versionCode) setApk(j); }).catch(() => undefined);
    fetch('/foogpro/api/health', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j: { players?: number } | null) => { if (typeof j?.players === 'number' && j.players >= 50) setPlayers(j.players); }).catch(() => undefined);
  }, []);
  const apkHref = apk ? `${APK_URL}?v=${apk.versionCode}` : APK_URL;
  const apkMeta = apk ? [`v${apk.versionName}`, `${(apk.size / 1024 / 1024).toFixed(1)} MB`, apk.date].filter(Boolean).join(' · ') : 'Android 5.0+';
  return (
    <section id="foogpro" className="fp" data-tour="foogpro">
      <div className="fp-in">
        <div className="fp-top">
          <div className="col" style={{ gap: 18 }}>
            <span className="fp-tag"><Icon n="sports_soccer" size={16} />{t('foogpro · mahalla futboli o‘yini')}</span>
            <h2 className="fp-logo">foog<span>pro</span></h2>
            <p className="fp-h">{t('Mahalladan katta futbolga. O‘yinchingizni yarating, mahallangizni chempion qiling.')}</p>
            <p className="fp-p">{t('Brauzerda va Android telefonda o‘ynaladigan bepul o‘yin: mashq qiling, ko‘chada o‘ynang, arenada battle va turnirlarda yuting, do‘stlaringizni mahallangizga chaqiring. O‘yin serverda saqlanadi – telefon almashsa ham hisob kodi bilan davom etasiz.')}</p>
            <div className="fp-cta">
              <a href={FOOGPRO_URL} className="btn btn-lg fp-play"><Icon n="play_arrow" fill size={22} />{t('Brauzerda o‘ynash')}</a>
              {!ios && (
                <a href={apkHref} download="foogpro.apk" className="btn btn-lg fp-apk">
                  <Icon n="download" size={22} />
                  <span className="col" style={{ alignItems: 'flex-start', lineHeight: 1.15 }}>
                    <span>{t('APK’ni yuklab olish')}</span>
                    <span className="fp-meta">{apkMeta}</span>
                  </span>
                </a>
              )}
            </div>
            <span className="fp-note">
              {ios
                ? t('iPhone’da: Safari’da o‘yinni oching → «Ulashish» → «Bosh ekranga qo‘shish». Ilova kabi ochiladi.')
                : apk && apk.versionCode >= 3
                  ? t('APK o‘yinni to‘g‘ridan-to‘g‘ri foog.uz dan ochadi, shuning uchun har doim eng yangi versiya. O‘rnatishda telefon so‘rasa, «Noma’lum ilovalar»ga ruxsat bering.')
                  : t('O‘rnatishda telefon so‘rasa, «Noma’lum ilovalar»ga ruxsat bering.')}
            </span>
            <div className="fp-stats">
              <span><b>{players != null ? players : '3–10'}</b>{players != null ? t('o‘yinchi mahallalarda') : t('kishi har mahallada')}</span>
              <span><b>8</b>{t('kishilik turnir')}</span>
              <span><b><Icon n="cameraswitch" size={26} /></b>{t('tik va yotiq ekran')}</span>
            </div>
          </div>
          <div className="fp-phones" aria-hidden="true">
            <div className="fp-phone fp-portrait"><img src="/landing/foogpro-tik.webp" alt="" width={390} height={844} loading="lazy" /></div>
            <div className="fp-phone fp-land"><img src="/landing/foogpro-yotiq.webp" alt="" width={844} height={390} loading="lazy" /></div>
          </div>
        </div>
        <div className="fp-grid">
          {FEATURES.map(([ic, title, d]) => (
            <div key={title} className="fp-card"><span className="fp-ic"><Icon n={ic} size={24} /></span><b>{t(title)}</b><span>{t(d)}</span></div>
          ))}
        </div>
      </div>
    </section>
  );
}
