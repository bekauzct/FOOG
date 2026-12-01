'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Gamepad2, LogOut, Trophy } from 'lucide-react';
import { Logo } from '@/components/brand';
import { Bar } from '@/components/charts';
import { Button, Card, EmptyState, PageLoader } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth, useRequireRole } from '@/lib/auth';
import { fmtDate } from '@/lib/constants';

/** Dashboard for registered players: join a game and see their history. */
export default function PlayerHome() {
  const { ready, user } = useRequireRole(['player', 'teacher', 'admin']);
  const { logout } = useAuth();
  const [history, setHistory] = useState(null);
  useEffect(() => { if (ready) api('/sessions/history/me').then((d) => setHistory(d.history)).catch(() => setHistory([])); }, [ready]);
  if (!ready) return <PageLoader />;

  const wins = history?.filter((h) => h.final_rank === 1).length ?? 0;
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="game-bg px-4 pb-24 pt-4 text-white sm:px-8">
        <div className="mx-auto flex max-w-4xl items-center justify-between">
          <Logo light subtitle={false} />
          <button onClick={logout} className="flex items-center gap-1 text-sm text-white/85 hover:text-white"><LogOut className="h-4 w-4" /> Chiqish</button>
        </div>
        <div className="mx-auto mt-8 max-w-4xl">
          <h1 className="text-3xl font-extrabold">Salom, {user.name.split(' ')[0]}! 👋</h1>
          <p className="text-white/85">Oʻyin PIN kodini kiriting va bellashuvga qoʻshiling.</p>
          <Link href="/join"><Button variant="yellow" size="lg" className="mt-5"><Gamepad2 className="h-5 w-5" /> Oʻyinga qoʻshilish</Button></Link>
        </div>
      </header>
      <main className="mx-auto -mt-16 max-w-4xl px-4 pb-10 sm:px-8">
        <div className="mb-5 grid grid-cols-2 gap-4">
          <Card className="p-5"><div className="text-sm text-slate-500">Oʻynalgan oʻyinlar</div><div className="text-3xl font-extrabold">{history?.length ?? '—'}</div></Card>
          <Card className="p-5"><div className="flex items-center gap-1 text-sm text-slate-500"><Trophy className="h-4 w-4 text-amber-500" /> Gʻalabalar</div><div className="text-3xl font-extrabold">{wins}</div></Card>
        </div>
        <Card>
          <h2 className="p-5 pb-2 text-lg font-bold">Oʻyinlar tarixi</h2>
          {history === null ? <PageLoader /> : history.length === 0 ? (
            <EmptyState icon={Gamepad2} title="Hali oʻyinlar yoʻq" text="Tizimga kirgan holda oʻyinga qoʻshilsangiz, natijalaringiz shu yerda saqlanadi." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {history.map((h) => {
                const acc = h.total_questions ? Math.round((h.correct_count / h.total_questions) * 100) : 0;
                return (
                  <li key={h.id} className="flex items-center gap-4 px-5 py-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 font-extrabold text-brand-700">{h.final_rank}</div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold">{h.quiz_title}</div>
                      <div className="text-xs text-slate-500">{fmtDate(h.ended_at)} · {h.final_rank}/{h.total_players} oʻrin · {h.score} ball</div>
                    </div>
                    <div className="w-28"><div className="mb-1 text-right text-xs font-semibold">{acc}%</div><Bar value={acc} color="bg-green-500" /></div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </main>
    </div>
  );
}
