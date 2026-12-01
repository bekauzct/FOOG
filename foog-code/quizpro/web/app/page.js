'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight, BarChart3, Brain, Download, FileText, Gamepad2, QrCode, Sparkles, Timer, Trophy, Users, Zap,
} from 'lucide-react';
import { Logo, Shape } from '@/components/brand';
import { Button } from '@/components/ui';
import { useAuth, homeFor } from '@/lib/auth';
import { ANSWER_STYLES } from '@/lib/constants';

const FEATURES = [
  { icon: Sparkles, title: 'AI bilan savollar', text: 'Mavzu yozing yoki PDF, Word, TXT yuklang — AI savollar, javob variantlari va izohlarni tayyorlaydi.', color: 'bg-violet-100 text-violet-600' },
  { icon: Zap, title: 'Real vaqt rejimi', text: 'Barcha qurilmalarda savol, taymer va natijalar bir vaqtda sinxronlanadi.', color: 'bg-amber-100 text-amber-600' },
  { icon: QrCode, title: 'PIN va QR kod', text: 'Oʻquvchilar roʻyxatdan oʻtmasdan, 6 xonali PIN yoki QR orqali qoʻshiladi.', color: 'bg-brand-100 text-brand-600' },
  { icon: Trophy, title: 'Ball va reyting', text: 'Tezlik va aniqlik uchun ball, ketma-ketlik bonusi, har savoldan keyin reyting.', color: 'bg-yellow-100 text-yellow-600' },
  { icon: BarChart3, title: 'Toʻliq tahlil', text: 'Har bir oʻquvchi va savol boʻyicha statistika: toʻgʻri, xato, javobsiz, vaqt.', color: 'bg-green-100 text-green-600' },
  { icon: Download, title: 'PDF va Excel', text: 'Natijalarni bir tugma bilan PDF yoki Excel formatida yuklab oling.', color: 'bg-rose-100 text-rose-600' },
];

const STEPS = [
  { icon: Brain, title: 'Yarating', text: 'AI yordamida yoki qoʻlda quiz tuzing va tahrirlang.' },
  { icon: Users, title: 'Taklif qiling', text: 'Ekranda PIN va QR kodni koʻrsating — oʻquvchilar telefondan kiradi.' },
  { icon: Gamepad2, title: 'Oʻynang va tahlil qiling', text: 'Jonli oʻyin, reyting va batafsil hisobot.' },
];

function JoinBox() {
  const [pin, setPin] = useState('');
  const router = useRouter();
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (/^\d{6}$/.test(pin)) router.push(`/join?pin=${pin}`); }}
      className="flex w-full max-w-md items-center gap-2 rounded-2xl bg-white p-2 shadow-xl"
    >
      <input
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric"
        size={1}
        placeholder="Oʻyin PIN kodi"
        aria-label="Oʻyin PIN kodi"
        className="min-w-0 flex-1 bg-transparent px-3 text-lg font-bold tracking-[.3em] text-slate-900 outline-none placeholder:tracking-normal placeholder:font-medium placeholder:text-slate-400"
      />
      <Button type="submit" size="lg" disabled={pin.length !== 6}>Kirish <ArrowRight className="h-4 w-4" /></Button>
    </form>
  );
}

export default function Landing() {
  const { user } = useAuth();
  return (
    <div className="min-h-screen overflow-x-hidden bg-white">
      <header className="absolute inset-x-0 top-0 z-10">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
          <Logo light subtitle={false} />
          <nav className="flex items-center gap-2">
            {user ? (
              <Link href={homeFor(user)}><Button variant="yellow">Kabinet</Button></Link>
            ) : (
              <>
                <Link href="/login" className="hidden sm:block"><Button variant="glass" size="md">Kirish</Button></Link>
                <Link href="/register"><Button variant="yellow">Bepul boshlash</Button></Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <section className="hero-bg relative overflow-hidden pb-20 pt-28 text-white sm:pt-36">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
          <div className="min-w-0 animate-rise">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-sm font-medium backdrop-blur">
              <Sparkles className="h-4 w-4 text-amber-300" /> AI bilan ishlaydi
            </span>
            <h1 className="mt-5 text-4xl font-extrabold leading-tight sm:text-5xl lg:text-6xl">
              Kahoot uslubida<br /><span className="text-amber-300">interaktiv quiz platformasi</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-white/85">
              Bir necha soniyada AI yordamida quiz yarating, sinfni PIN orqali taklif qiling va real vaqtda bellashing.
              Oʻzbek, rus va ingliz tillarida.
            </p>
            <div className="mt-8 flex flex-col gap-4">
              <JoinBox />
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-white/85">
                <span className="flex items-center gap-1.5"><Zap className="h-4 w-4" /> Real vaqt rejimi</span>
                <span className="flex items-center gap-1.5"><Users className="h-4 w-4" /> Koʻp ishtirokchi</span>
                <span className="flex items-center gap-1.5"><FileText className="h-4 w-4" /> PDF, Word, TXT</span>
                <span className="flex items-center gap-1.5"><Timer className="h-4 w-4" /> Taymer va ball</span>
              </div>
            </div>
          </div>

          {/* Product illustration */}
          <div className="relative mx-auto w-full min-w-0 max-w-lg animate-pop">
            <div className="rounded-3xl border-8 border-slate-800 bg-slate-900 p-4 shadow-2xl">
              <div className="rounded-2xl bg-gradient-to-br from-brand-700 to-violet-700 p-5">
                <div className="mb-3 flex items-center justify-between text-xs text-white/80">
                  <span>3 / 10</span>
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-lg font-extrabold text-brand-700">14</span>
                  <span>12 javob</span>
                </div>
                <div className="mb-4 rounded-xl bg-white p-4 text-center font-bold text-slate-900">Oʻzbekiston poytaxti qaysi shahar?</div>
                <div className="grid grid-cols-2 gap-2">
                  {['Samarqand', 'Toshkent', 'Buxoro', 'Xiva'].map((t, i) => (
                    <div key={t} className={`${ANSWER_STYLES[i].bg} flex items-center gap-2 rounded-lg p-3 text-sm font-bold text-white`}>
                      <Shape index={i} className="h-4 w-4" /> {t}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="mx-auto h-4 w-2/3 rounded-b-2xl bg-slate-700" />
            <div className="absolute -top-6 right-0 sm:-right-4 animate-float rounded-2xl bg-white p-3 text-slate-900 shadow-xl">
              <div className="flex items-center gap-2"><Trophy className="h-6 w-6 text-amber-500" /><div><div className="text-xs text-slate-500">1-oʻrin</div><div className="font-bold">Gulnora · 2 840</div></div></div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <h2 className="text-center text-3xl font-extrabold text-slate-900">Qanday ishlaydi?</h2>
        <div className="mt-10 grid gap-6 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <div key={s.title} className="relative rounded-2xl border border-slate-100 p-6 shadow-card">
              <div className="absolute -top-4 left-6 flex h-8 w-8 items-center justify-center rounded-full bg-amber-400 font-extrabold">{i + 1}</div>
              <s.icon className="h-8 w-8 text-brand-600" />
              <h3 className="mt-3 text-lg font-bold">{s.title}</h3>
              <p className="mt-1 text-slate-600">{s.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="bg-slate-50 py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <h2 className="text-center text-3xl font-extrabold text-slate-900">Darsni oʻyinga aylantiring</h2>
          <p className="mx-auto mt-3 max-w-2xl text-center text-slate-600">Oʻqituvchilar uchun barcha kerakli vositalar bir joyda.</p>
          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl bg-white p-6 shadow-card transition hover:-translate-y-1">
                <div className={`inline-flex rounded-xl p-3 ${f.color}`}><f.icon className="h-6 w-6" /></div>
                <h3 className="mt-4 text-lg font-bold">{f.title}</h3>
                <p className="mt-1 text-slate-600">{f.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <div className="flex flex-col items-center gap-6 rounded-3xl bg-gradient-to-r from-brand-600 to-violet-600 px-6 py-14 text-center text-white">
          <h2 className="text-3xl font-extrabold">Birinchi quizingizni 1 daqiqada yarating</h2>
          <p className="max-w-xl text-white/85">Roʻyxatdan oʻting, mavzuni yozing — qolganini AI bajaradi.</p>
          <Link href="/register"><Button variant="yellow" size="xl">Bepul boshlash <ArrowRight className="h-5 w-5" /></Button></Link>
        </div>
      </section>

      <footer className="border-t border-slate-100 py-8 text-center text-sm text-slate-500">
        © {new Date().getFullYear()} QuizPro · Interaktiv quiz platforma
      </footer>
    </div>
  );
}
