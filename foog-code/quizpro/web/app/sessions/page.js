'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart3, Play, Radio, Users } from 'lucide-react';
import AppShell from '@/components/AppShell';
import StartGameModal from '@/components/StartGameModal';
import { Badge, Button, Card, EmptyState, PageLoader, Select } from '@/components/ui';
import { api } from '@/lib/api';
import { GAME_MODES, fmtDate, label } from '@/lib/constants';

export default function Sessions() {
  const [sessions, setSessions] = useState(null);
  const [quizzes, setQuizzes] = useState([]);
  const [pick, setPick] = useState('');
  const [play, setPlay] = useState(null);

  useEffect(() => {
    api('/sessions?limit=100').then((d) => setSessions(d.sessions)).catch(() => setSessions([]));
    api('/quizzes').then((d) => { const q = d.quizzes.filter((x) => x.questionCount > 0); setQuizzes(q); setPick(q[0]?.id || ''); });
  }, []);

  const live = sessions?.filter((s) => s.live && s.status !== 'finished') ?? [];
  const past = sessions?.filter((s) => s.status === 'finished') ?? [];

  return (
    <AppShell title="Oʻyinlar / Sessiyalar" subtitle="Jonli oʻyinlarni boshqaring va yangi sessiya oching">
      <Card className="mb-6 flex flex-col gap-3 p-5 sm:flex-row sm:items-end">
        <div className="flex-1">
          <div className="mb-1.5 text-sm font-medium text-slate-700">Yangi oʻyin sessiyasi</div>
          {quizzes.length ? (
            <Select value={pick} onChange={(e) => setPick(e.target.value)} options={quizzes.map((q) => ({ value: q.id, label: `${q.title} (${q.questionCount} savol)` }))} />
          ) : <div className="text-sm text-slate-500">Avval savollari bor quiz yarating.</div>}
        </div>
        <Button size="lg" disabled={!pick} onClick={() => setPlay(quizzes.find((q) => q.id === pick))}><Play className="h-5 w-5" /> PIN yaratish</Button>
      </Card>

      {sessions === null ? <PageLoader /> : (
        <>
          {live.length > 0 && (
            <section className="mb-6">
              <h2 className="mb-3 flex items-center gap-2 text-lg font-bold"><Radio className="h-5 w-5 animate-pulse text-red-500" /> Jonli oʻyinlar</h2>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {live.map((s) => (
                  <Card key={s.id} className="p-5">
                    <div className="font-bold">{s.quiz_title}</div>
                    <div className="mt-1 font-mono text-2xl font-extrabold tracking-widest text-brand-700">{s.pin}</div>
                    <div className="mt-1 text-sm text-slate-500">{label(GAME_MODES, s.mode)} · {s.players} ishtirokchi · {s.status === 'lobby' ? 'Lobby' : 'Davom etmoqda'}</div>
                    <Link href={`/host/${s.id}`}><Button className="mt-3 w-full">Ekranni ochish</Button></Link>
                  </Card>
                ))}
              </div>
            </section>
          )}
          <h2 className="mb-3 text-lg font-bold">Oʻtkazilgan oʻyinlar</h2>
          {past.length === 0 ? (
            <Card><EmptyState icon={Play} title="Hali oʻyinlar yoʻq" text="Quiz tanlang va birinchi oʻyiningizni boshlang." /></Card>
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-slate-50 text-left text-slate-600"><tr>
                  <th className="px-5 py-3">Quiz</th><th className="px-3 py-3">Rejim</th><th className="px-3 py-3">Sana</th><th className="px-3 py-3">Ishtirokchilar</th><th className="px-3 py-3">Natija</th><th className="px-3 py-3" />
                </tr></thead>
                <tbody>
                  {past.map((s) => (
                    <tr key={s.id} className="border-t border-slate-100">
                      <td className="px-5 py-3 font-semibold">{s.quiz_title}</td>
                      <td className="px-3 py-3"><Badge color="blue">{label(GAME_MODES, s.mode)}</Badge></td>
                      <td className="px-3 py-3 text-slate-600">{fmtDate(s.started_at)}</td>
                      <td className="px-3 py-3"><span className="flex items-center gap-1"><Users className="h-4 w-4 text-slate-400" />{s.players}</span></td>
                      <td className="px-3 py-3 font-bold">{s.avg_accuracy}%</td>
                      <td className="px-3 py-3 text-right"><Link href={`/results/${s.id}`}><Button size="sm" variant="outline"><BarChart3 className="h-4 w-4" /> Tahlil</Button></Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </>
      )}
      {play && <StartGameModal quiz={play} onClose={() => setPlay(null)} />}
    </AppShell>
  );
}
