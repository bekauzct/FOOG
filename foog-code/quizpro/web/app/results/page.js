'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart3, ChevronRight, Users } from 'lucide-react';
import AppShell from '@/components/AppShell';
import { Bar } from '@/components/charts';
import { Card, EmptyState, PageLoader } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/constants';

export default function Results() {
  const [sessions, setSessions] = useState(null);
  useEffect(() => { api('/sessions?limit=100').then((d) => setSessions(d.sessions.filter((s) => s.status === 'finished'))).catch(() => setSessions([])); }, []);

  return (
    <AppShell title="Natijalar va tahlil" subtitle="Har bir oʻyin boʻyicha batafsil statistika va eksport">
      {sessions === null ? <PageLoader /> : sessions.length === 0 ? (
        <Card><EmptyState icon={BarChart3} title="Hali natijalar yoʻq" text="Oʻyin oʻtkazilgandan soʻng natijalar shu yerda paydo boʻladi." /></Card>
      ) : (
        <div className="grid gap-3">
          {sessions.map((s) => (
            <Link key={s.id} href={`/results/${s.id}`}>
              <Card className="flex items-center gap-4 p-4 transition hover:border-brand-200 hover:shadow-md">
                <div className="rounded-xl bg-brand-50 p-3 text-brand-600"><BarChart3 className="h-6 w-6" /></div>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold">{s.quiz_title}</div>
                  <div className="text-sm text-slate-500">{fmtDate(s.started_at)} · <Users className="inline h-3.5 w-3.5" /> {s.players}</div>
                </div>
                <div className="hidden w-40 sm:block">
                  <div className="mb-1 text-right text-sm font-bold">{s.avg_accuracy}%</div>
                  <Bar value={s.avg_accuracy} color={s.avg_accuracy >= 70 ? 'bg-green-500' : s.avg_accuracy >= 40 ? 'bg-amber-500' : 'bg-red-500'} />
                </div>
                <ChevronRight className="h-5 w-5 text-slate-400" />
              </Card>
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  );
}
