'use client';
import { useEffect, useMemo, useState } from 'react';
import { Search, Trophy, Users } from 'lucide-react';
import AppShell from '@/components/AppShell';
import { Bar } from '@/components/charts';
import { Card, EmptyState, Input, PageLoader } from '@/components/ui';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/constants';

export default function Participants() {
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  useEffect(() => { api('/stats/participants').then((d) => setRows(d.participants)).catch(() => setRows([])); }, []);
  const filtered = useMemo(() => rows?.filter((r) => r.nickname.toLowerCase().includes(q.toLowerCase())) ?? [], [rows, q]);

  return (
    <AppShell title="Ishtirokchilar" subtitle="Oʻyinlaringiz ishtirokchilari boʻyicha umumiy statistika (nik boʻyicha guruhlangan)">
      <div className="relative mb-4 max-w-sm">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input className="pl-9" placeholder="Nik boʻyicha qidirish…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {rows === null ? <PageLoader /> : filtered.length === 0 ? (
        <Card><EmptyState icon={Users} title="Ishtirokchilar yoʻq" text="Oʻyin oʻtkazilgandan soʻng ishtirokchilar shu yerda koʻrinadi." /></Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-slate-600"><tr>
              <th className="px-5 py-3">Ishtirokchi</th><th className="px-3 py-3">Oʻyinlar</th><th className="px-3 py-3">Gʻalabalar</th><th className="px-3 py-3">Jami ball</th><th className="px-3 py-3">Oʻrtacha ball</th><th className="w-44 px-3 py-3">Aniqlik</th><th className="px-3 py-3">Oxirgi oʻyin</th>
            </tr></thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.nickname} className="border-t border-slate-100">
                  <td className="px-5 py-3 font-semibold">{r.nickname}</td>
                  <td className="px-3 py-3">{r.games}</td>
                  <td className="px-3 py-3">{r.wins > 0 ? <span className="flex items-center gap-1 font-bold text-amber-600"><Trophy className="h-4 w-4" />{r.wins}</span> : 0}</td>
                  <td className="px-3 py-3 font-bold tabular-nums">{r.total_score.toLocaleString('ru-RU')}</td>
                  <td className="px-3 py-3 tabular-nums">{r.avg_score.toLocaleString('ru-RU')}</td>
                  <td className="px-3 py-3"><div className="flex items-center gap-2"><Bar value={r.accuracy} color={r.accuracy >= 70 ? 'bg-green-500' : r.accuracy >= 40 ? 'bg-amber-500' : 'bg-red-500'} /><span className="w-10 text-right font-semibold">{r.accuracy}%</span></div></td>
                  <td className="px-3 py-3 text-slate-500">{fmtDate(r.last_played)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </AppShell>
  );
}
