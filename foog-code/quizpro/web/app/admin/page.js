'use client';
import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Activity, ClipboardList, Gamepad2, Radio, Search, Shield, Trash2, UserPlus, Users } from 'lucide-react';
import AppShell from '@/components/AppShell';
import { Badge, Button, Card, Input, PageLoader, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmtDate } from '@/lib/constants';

const ROLES = [{ value: 'teacher', label: 'Oʻqituvchi' }, { value: 'player', label: 'Oʻyinchi' }, { value: 'admin', label: 'Admin' }];
const STATUS = { finished: ['Yakunlangan', 'green'], running: ['Davom etmoqda', 'blue'], lobby: ['Lobby', 'amber'], aborted: ['Bekor qilingan', 'slate'] };

export default function Admin() {
  const { user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState('users');
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [quizzes, setQuizzes] = useState(null);
  const [q, setQ] = useState('');

  const loadAll = () => {
    api('/admin/stats').then((d) => setStats(d.stats)).catch((e) => toast(e.message, 'error'));
    api('/admin/sessions').then((d) => setSessions(d.sessions)).catch(() => {});
    api('/admin/quizzes').then((d) => setQuizzes(d.quizzes)).catch(() => {});
  };
  useEffect(loadAll, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const t = setTimeout(() => api(`/admin/users?q=${encodeURIComponent(q)}`).then((d) => setUsers(d.users)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);

  async function patchUser(id, body) {
    try {
      const d = await api(`/admin/users/${id}`, { method: 'PATCH', body });
      setUsers((u) => u.map((x) => (x.id === id ? { ...x, ...d.user } : x)));
      toast('Saqlandi');
    } catch (e) { toast(e.message, 'error'); }
  }
  async function endSession(id) {
    try { await api(`/admin/sessions/${id}/end`, { method: 'POST' }); toast('Oʻyin yakunlandi'); loadAll(); } catch (e) { toast(e.message, 'error'); }
  }
  async function deleteQuiz(id) {
    if (!confirm('Quiz oʻchirilsinmi?')) return;
    try { await api(`/admin/quizzes/${id}`, { method: 'DELETE' }); setQuizzes((x) => x.filter((z) => z.id !== id)); toast('Oʻchirildi'); } catch (e) { toast(e.message, 'error'); }
  }

  if (user && user.role !== 'admin') return <AppShell title="Admin panel"><Card className="p-8 text-center">Ruxsat yoʻq</Card></AppShell>;

  return (
    <AppShell title="Admin panel" subtitle="Platforma foydalanuvchilari, oʻyinlar va kontentni boshqarish">
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {stats ? [
          { i: Users, l: 'Foydalanuvchilar', v: stats.users, s: `+${stats.new_users_7d} (7 kun)` },
          { i: Shield, l: 'Oʻqituvchilar', v: stats.teachers },
          { i: ClipboardList, l: 'Quizlar', v: stats.quizzes },
          { i: Gamepad2, l: 'Oʻyinlar', v: stats.games, s: `${stats.participants} ishtirokchi` },
          { i: Radio, l: 'Jonli oʻyinlar', v: stats.liveGames, s: `${stats.answers} javob jami` },
        ].map((x) => (
          <Card key={x.l} className="p-5">
            <div className="flex items-center gap-2 text-sm text-slate-500"><x.i className="h-4 w-4" />{x.l}</div>
            <div className="mt-1 text-3xl font-extrabold">{x.v}</div>
            {x.s && <div className="text-xs text-slate-400">{x.s}</div>}
          </Card>
        )) : <PageLoader />}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {[['users', 'Foydalanuvchilar', UserPlus], ['sessions', 'Oʻyinlar', Activity], ['quizzes', 'Quizlar', ClipboardList]].map(([v, l, I]) => (
          <button key={v} onClick={() => setTab(v)} className={clsx('flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold', tab === v ? 'bg-brand-600 text-white' : 'bg-white text-slate-600 shadow-card')}><I className="h-4 w-4" />{l}</button>
        ))}
      </div>

      {tab === 'users' && (
        <>
          <div className="relative mb-3 max-w-sm"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input className="pl-9" placeholder="Ism yoki email…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-slate-50 text-left text-slate-600"><tr><th className="px-5 py-3">Foydalanuvchi</th><th className="px-3 py-3">Rol</th><th className="px-3 py-3">Quizlar</th><th className="px-3 py-3">Oʻyinlar</th><th className="px-3 py-3">Roʻyxatdan oʻtgan</th><th className="px-3 py-3">Holat</th></tr></thead>
              <tbody>
                {users?.map((u) => (
                  <tr key={u.id} className="border-t border-slate-100">
                    <td className="px-5 py-3"><div className="font-semibold">{u.name}</div><div className="text-xs text-slate-500">{u.email}</div></td>
                    <td className="px-3 py-3">
                      <select value={u.role} disabled={u.id === user?.id} onChange={(e) => patchUser(u.id, { role: e.target.value })} className="rounded-lg border border-slate-200 px-2 py-1">
                        {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-3">{u.quizzes}</td>
                    <td className="px-3 py-3">{u.games}</td>
                    <td className="px-3 py-3 text-slate-500">{fmtDate(u.created_at)}</td>
                    <td className="px-3 py-3">
                      <Button size="sm" variant={u.is_active ? 'outline' : 'danger'} disabled={u.id === user?.id} onClick={() => patchUser(u.id, { isActive: !u.is_active })}>
                        {u.is_active ? 'Faol' : 'Bloklangan'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}

      {tab === 'sessions' && (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-slate-600"><tr><th className="px-5 py-3">Quiz</th><th className="px-3 py-3">Boshlovchi</th><th className="px-3 py-3">PIN</th><th className="px-3 py-3">Ishtirokchilar</th><th className="px-3 py-3">Sana</th><th className="px-3 py-3">Holat</th><th /></tr></thead>
            <tbody>
              {sessions?.map((s) => (
                <tr key={s.id} className="border-t border-slate-100">
                  <td className="px-5 py-3 font-semibold">{s.quiz_title}</td>
                  <td className="px-3 py-3">{s.host_name}</td>
                  <td className="px-3 py-3 font-mono">{s.pin}</td>
                  <td className="px-3 py-3">{s.players}</td>
                  <td className="px-3 py-3 text-slate-500">{fmtDate(s.created_at)}</td>
                  <td className="px-3 py-3"><Badge color={STATUS[s.status][1]}>{STATUS[s.status][0]}</Badge></td>
                  <td className="px-3 py-3 text-right">{s.live && s.status !== 'finished' && <Button size="sm" variant="danger" onClick={() => endSession(s.id)}>Yakunlash</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'quizzes' && (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-sm">
            <thead className="bg-slate-50 text-left text-slate-600"><tr><th className="px-5 py-3">Quiz</th><th className="px-3 py-3">Muallif</th><th className="px-3 py-3">Savollar</th><th className="px-3 py-3">Manba</th><th className="px-3 py-3">Yaratilgan</th><th /></tr></thead>
            <tbody>
              {quizzes?.map((x) => (
                <tr key={x.id} className="border-t border-slate-100">
                  <td className="px-5 py-3 font-semibold">{x.title}</td>
                  <td className="px-3 py-3">{x.owner_name}</td>
                  <td className="px-3 py-3">{x.questions}</td>
                  <td className="px-3 py-3"><Badge color={x.source === 'manual' ? 'slate' : 'purple'}>{x.source === 'manual' ? 'Qoʻlda' : 'AI'}</Badge></td>
                  <td className="px-3 py-3 text-slate-500">{fmtDate(x.created_at)}</td>
                  <td className="px-3 py-3 text-right"><Button size="sm" variant="outline" onClick={() => deleteQuiz(x.id)}><Trash2 className="h-4 w-4 text-red-500" /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </AppShell>
  );
}
