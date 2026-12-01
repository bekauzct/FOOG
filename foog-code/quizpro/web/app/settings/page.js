'use client';
import { useEffect, useState } from 'react';
import { CheckCircle2, LogOut, Sparkles, Volume2, XCircle } from 'lucide-react';
import AppShell from '@/components/AppShell';
import AiKeyCard from '@/components/AiKeyCard';
import McpCard from '@/components/McpCard';
import { Button, Card } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { isMuted, play, setMuted } from '@/lib/sound';

export default function Settings() {
  const { user, logout } = useAuth();
  const [ai, setAi] = useState(null);
  const [muted, setM] = useState(false);
  useEffect(() => { setM(isMuted()); api('/ai/status').then(setAi).catch(() => {}); }, []);

  return (
    <AppShell title="Sozlamalar" subtitle="Profil va platforma sozlamalari">
      <div className="grid max-w-3xl gap-5">
        <Card className="p-6">
          <h3 className="mb-4 text-lg font-bold">Profil</h3>
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-600 text-2xl font-bold text-white">{user?.name[0]}</div>
            <div><div className="text-lg font-semibold">{user?.name}</div><div className="text-slate-500">{user?.email}</div></div>
          </div>
        </Card>
        <Card className="flex items-center justify-between gap-4 p-6">
          <div className="flex items-center gap-3"><Volume2 className="h-6 w-6 text-brand-600" /><div><div className="font-semibold">Ovoz effektlari</div><div className="text-sm text-slate-500">Oʻyin ekranidagi tovushlar (shu brauzer uchun)</div></div></div>
          <Button variant={muted ? 'outline' : 'primary'} onClick={() => { setMuted(!muted); setM(!muted); if (muted) play('correct'); }}>{muted ? 'Oʻchiq' : 'Yoqilgan'}</Button>
        </Card>
        {(user?.role === 'teacher' || user?.role === 'admin') && <AiKeyCard />}
        {(user?.role === 'teacher' || user?.role === 'admin') && <McpCard />}
        {ai && !ai.own && (
          <Card className="flex items-center justify-between gap-4 p-6">
            <div className="flex items-center gap-3"><Sparkles className="h-6 w-6 text-violet-600" /><div><div className="font-semibold">Platformaning umumiy AI’si</div><div className="text-sm text-slate-500">O‘z kalitingiz bo‘lmasa ishlatiladi (soatlik limit bilan).</div></div></div>
            {ai.available
              ? <span className="flex items-center gap-1 font-semibold text-green-600"><CheckCircle2 className="h-5 w-5" /> {ai.mock ? 'Test rejimi' : 'Ulangan'}</span>
              : <span className="flex items-center gap-1 font-semibold text-red-500"><XCircle className="h-5 w-5" /> Yo‘q</span>}
          </Card>
        )}
        <div><Button variant="danger" onClick={logout}><LogOut className="h-4 w-4" /> Chiqish</Button></div>
      </div>
    </AppShell>
  );
}
