'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';
import {
  ArrowRight, BookOpen, ChevronRight, ClipboardList, Download, Play, QrCode, Sparkles, TrendingDown, TrendingUp, Trophy, Upload, Users, Zap, Plus, BarChart3,
} from 'lucide-react';
import AppShell from '@/components/AppShell';
import { Shape } from '@/components/brand';
import { Donut, LineChart } from '@/components/charts';
import { Badge, Button, Card, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { ANSWER_STYLES, fmtDate } from '@/lib/constants';

function StatCard({ icon: Icon, label, value, growth, suffix, tint }) {
  const up = growth >= 0;
  return (
    <Card className="flex items-center gap-4 p-5">
      <div className={clsx('rounded-2xl p-3', tint)}><Icon className="h-8 w-8" /></div>
      <div className="min-w-0 flex-1">
        <div className="text-sm text-slate-500">{label}</div>
        <div className="flex items-end justify-between gap-2">
          <span className="text-3xl font-extrabold text-slate-900">{value.toLocaleString('ru-RU')}{suffix}</span>
          {growth !== undefined && (
            <span className={clsx('flex items-center gap-1 text-sm font-semibold', up ? 'text-green-600' : 'text-red-500')}>
              {up ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}{up ? '+' : ''}{growth}%
            </span>
          )}
        </div>
      </div>
    </Card>
  );
}

const MONTHS = ['yan', 'fev', 'mar', 'apr', 'may', 'iyn', 'iyl', 'avg', 'sen', 'okt', 'noy', 'dek'];

const QUICK = [
  { href: '/ai', label: 'AI bilan quiz yaratish', icon: Sparkles, color: 'text-violet-600' },
  { href: '/quizzes', label: 'Oʻyin sessiyasini boshlash', icon: Play, color: 'text-brand-600' },
  { href: '/quizzes', label: 'PIN / QR kod yaratish', icon: QrCode, color: 'text-slate-700' },
  { href: '/ai?tab=file', label: 'Fayldan savollar yuklash', sub: 'PDF, Word, TXT', icon: Upload, color: 'text-violet-600' },
  { href: '/results', label: 'Natijalarni yuklab olish', sub: 'PDF, Excel', icon: Download, color: 'text-green-600' },
];

export default function Dashboard() {
  const [days, setDays] = useState(30);
  const [stats, setStats] = useState(null);
  const [sessions, setSessions] = useState(null);

  useEffect(() => {
    api(`/stats/dashboard?days=${days}`).then(setStats).catch(() => setStats(false));
  }, [days]);
  useEffect(() => {
    api('/sessions?limit=5').then((d) => setSessions(d.sessions)).catch(() => setSessions([]));
  }, []);

  const chart = stats ? stats.activity.map((a) => {
    const d = new Date(a.day);
    return { label: `${d.getDate()}-${MONTHS[d.getMonth()]}`, value: a.participants };
  }) : [];

  return (
    <AppShell>
      {/* Hero */}
      <section className="hero-bg relative mb-6 overflow-hidden rounded-3xl p-6 text-white sm:p-8">
        <div className="relative z-10 max-w-2xl">
          <h2 className="text-3xl font-extrabold leading-tight sm:text-4xl">
            Kahoot uslubida<br /><span className="text-amber-300">interaktiv quiz platformasi</span>
          </h2>
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/90">
            <span className="flex items-center gap-1.5"><Zap className="h-4 w-4 text-amber-300" /> Real vaqt rejimi</span>
            <span className="flex items-center gap-1.5"><Users className="h-4 w-4 text-amber-300" /> Koʻp ishtirokchi</span>
            <span className="flex items-center gap-1.5"><Sparkles className="h-4 w-4 text-amber-300" /> AI bilan savollar</span>
            <span className="flex items-center gap-1.5"><BarChart3 className="h-4 w-4 text-amber-300" /> Toʻliq tahlil</span>
          </div>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link href="/ai"><Button variant="yellow" size="lg"><Plus className="h-5 w-5" /> Yangi quiz yaratish</Button></Link>
            <Link href="/quizzes"><Button variant="glass" size="lg"><Play className="h-5 w-5" /> Oʻyin oʻtkazish (PIN)</Button></Link>
          </div>
        </div>
        <div className="pointer-events-none absolute -right-6 bottom-0 top-0 hidden w-80 items-center justify-center lg:flex">
          <div className="grid rotate-6 grid-cols-2 gap-3">
            {ANSWER_STYLES.map((s, i) => (
              <div key={i} className={clsx(s.bg, 'flex h-24 w-24 animate-float items-center justify-center rounded-2xl shadow-xl')} style={{ animationDelay: `${i * 0.4}s` }}>
                <Shape index={i} className="h-10 w-10" />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {stats ? (
          <>
            <StatCard icon={ClipboardList} label="Jami quizlar" value={stats.totals.quizzes} growth={stats.totals.quizzesGrowth} tint="bg-violet-100 text-violet-600" />
            <StatCard icon={Play} label="Oʻtkazilgan oʻyinlar" value={stats.totals.games} growth={stats.totals.gamesGrowth} tint="bg-brand-100 text-brand-600" />
            <StatCard icon={Users} label="Jami ishtirokchilar" value={stats.totals.participants} growth={stats.totals.participantsGrowth} tint="bg-indigo-100 text-indigo-600" />
            <StatCard icon={Trophy} label="Oʻrtacha natija" value={stats.totals.averageScore} suffix="%" growth={stats.totals.averageScoreDelta} tint="bg-amber-100 text-amber-600" />
          </>
        ) : (
          [0, 1, 2, 3].map((i) => <Card key={i} className="h-[104px] animate-pulse bg-slate-100" />)
        )}
      </section>

      <section className="mb-6 grid gap-6 xl:grid-cols-12">
        <Card className="p-5 xl:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-lg font-bold">Faollik statistikasi</h3>
            <div className="flex rounded-xl bg-slate-100 p-1 text-sm">
              {[7, 30, 90].map((d) => (
                <button key={d} onClick={() => setDays(d)} className={clsx('rounded-lg px-3 py-1 font-medium transition', days === d ? 'bg-brand-600 text-white shadow' : 'text-slate-600')}>
                  {d} kun
                </button>
              ))}
            </div>
          </div>
          {stats ? <LineChart data={chart} /> : <div className="flex h-52 items-center justify-center"><Spinner /></div>}
        </Card>

        <Card className="p-5 xl:col-span-4">
          <h3 className="mb-4 text-lg font-bold">Savollar boʻyicha natija</h3>
          {stats && (
            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <Donut
                center={`${stats.answers.correct}%`}
                sub="Toʻgʻri javoblar"
                segments={[
                  { value: stats.answers.correct, color: '#16a34a' },
                  { value: stats.answers.wrong, color: '#ef4444' },
                  { value: stats.answers.unanswered, color: '#cbd5e1' },
                ]}
              />
              <ul className="w-full space-y-3 text-sm">
                {[
                  ['Toʻgʻri javob', stats.answers.correct, 'bg-green-600'],
                  ['Notoʻgʻri javob', stats.answers.wrong, 'bg-red-500'],
                  ['Javobsiz', stats.answers.unanswered, 'bg-slate-300'],
                ].map(([l, v, c]) => (
                  <li key={l} className="flex items-center gap-2">
                    <span className={`h-3 w-3 rounded ${c}`} /> <span className="flex-1 text-slate-600">{l}</span> <b>{v}%</b>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>

        <Card className="p-5 xl:col-span-3">
          <h3 className="mb-3 flex items-center gap-2 text-lg font-bold"><Zap className="h-5 w-5 text-amber-500" /> Tezkor amallar</h3>
          <div className="space-y-2">
            {QUICK.map((q) => (
              <Link key={q.label} href={q.href} className="flex items-center gap-3 rounded-xl border border-slate-100 px-3 py-2.5 transition hover:border-brand-200 hover:bg-brand-50/50">
                <q.icon className={clsx('h-5 w-5', q.color)} />
                <span className="flex-1 text-sm font-medium leading-tight">{q.label}{q.sub && <span className="block text-xs text-slate-500">{q.sub}</span>}</span>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </Link>
            ))}
          </div>
        </Card>
      </section>

      <section className="grid gap-6 xl:grid-cols-12">
        <Card className="overflow-hidden xl:col-span-8">
          <div className="flex items-center justify-between p-5 pb-3">
            <h3 className="text-lg font-bold">Soʻnggi oʻyinlar</h3>
            <Link href="/results" className="flex items-center gap-1 text-sm font-semibold text-brand-600 hover:underline">Barchasini koʻrish <ArrowRight className="h-4 w-4" /></Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr><th className="px-5 py-2 font-semibold">Nomi</th><th className="px-3 py-2 font-semibold">Sana</th><th className="px-3 py-2 font-semibold">Ishtirokchilar</th><th className="px-3 py-2 font-semibold">Oʻrtacha natija</th><th className="px-3 py-2 font-semibold">Holat</th></tr>
              </thead>
              <tbody>
                {sessions === null && <tr><td colSpan={5} className="py-8 text-center"><Spinner className="mx-auto" /></td></tr>}
                {sessions?.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-slate-500">Hali oʻyinlar oʻtkazilmagan</td></tr>}
                {sessions?.map((s) => (
                  <tr key={s.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-5 py-3 font-semibold">
                      <Link href={s.status === 'finished' ? `/results/${s.id}` : `/host/${s.id}`} className="flex items-center gap-2 hover:text-brand-600">
                        <BookOpen className="h-4 w-4 text-brand-500" />{s.quiz_title}
                      </Link>
                    </td>
                    <td className="px-3 py-3 text-slate-600">{fmtDate(s.started_at || s.created_at)}</td>
                    <td className="px-3 py-3"><span className="flex items-center gap-1.5"><Users className="h-4 w-4 text-slate-400" />{s.players}</span></td>
                    <td className="px-3 py-3 font-bold">{s.status === 'finished' ? `${s.avg_accuracy}%` : '—'}</td>
                    <td className="px-3 py-3">
                      {s.status === 'finished' ? <Badge color="green">Yakunlandi</Badge> : s.live ? <Badge color="blue">Jonli</Badge> : <Badge>Toʻxtatilgan</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-violet-600 to-brand-600 p-6 text-white xl:col-span-4">
          <div className="flex items-start gap-4">
            <div className="rounded-2xl bg-white/15 p-3 text-3xl font-extrabold backdrop-blur">AI</div>
            <div>
              <h3 className="text-xl font-bold">AI bilan quiz yaratish</h3>
              <p className="mt-1 text-sm text-white/85">Mavzu, hujjat yoki darslikdan avtomatik savollar va javoblar generatsiyasi.</p>
            </div>
          </div>
          <Link href="/ai"><Button variant="yellow" className="mt-6">Hoziroq sinab koʻring <ArrowRight className="h-4 w-4" /></Button></Link>
        </div>
      </section>
    </AppShell>
  );
}
