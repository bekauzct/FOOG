'use client';
// OAuth ruxsat sahifasi: MCP ilovasi (Claude, ChatGPT…) o'qituvchining QuizPro hisobiga ulanishni so'raydi.
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { BarChart3, Check, Gamepad2, Layers, Pencil, ShieldCheck, X } from 'lucide-react';
import { Logo } from '@/components/brand';
import { Button, Card, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const PERMS = [
  [Layers, 'Quizlaringizni ko‘rish'],
  [Pencil, 'Yangi quiz yaratish va tahrirlash'],
  [Gamepad2, 'O‘yin ochish (PIN yaratish)'],
  [BarChart3, 'O‘yin natijalarini ko‘rish'],
];

function Consent() {
  const params = useSearchParams();
  const router = useRouter();
  const { user, loading } = useAuth();
  const id = params.get('request') || '';
  const [req, setReq] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    if (loading) return;
    if (!user) { router.replace(`/login?next=${encodeURIComponent(`/oauth/consent?request=${id}`)}`); return; }
    api(`/oauth/request/${encodeURIComponent(id)}`).then(setReq).catch((e) => setErr(e.message));
  }, [loading, user, id, router]);

  const decide = async (approve) => {
    setBusy(approve ? 'yes' : 'no');
    try {
      const r = await api(`/oauth/request/${encodeURIComponent(id)}`, { method: 'POST', body: { approve } });
      window.location.href = r.redirect;
    } catch (e) { setErr(e.message); setBusy(null); }
  };

  const teacher = user && (user.role === 'teacher' || user.role === 'admin');
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-600 to-violet-700 p-4">
      <Card className="w-full max-w-md p-7">
        <div className="mb-5 flex justify-center"><Logo /></div>
        {err ? (
          <div className="text-center"><p className="font-semibold text-red-600">{err}</p></div>
        ) : !req || !user ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : !teacher ? (
          <p className="text-center text-slate-600">Ilovalarni faqat o‘qituvchi hisobi ulay oladi. O‘yinchi hisobidan kirgansiz.</p>
        ) : (
          <>
            <h1 className="text-center text-xl font-bold"><span className="text-brand-700">{req.clientName}</span> QuizPro hisobingizga ulanmoqchi</h1>
            <p className="mt-2 text-center text-sm text-slate-500">
              {user.name} ({user.email}){req.verifiedDomain ? <> · ilova: <b>{req.verifiedDomain}</b></> : null}
            </p>
            <div className="mt-5 rounded-2xl bg-slate-50 p-4">
              <div className="mb-2 text-sm font-semibold text-slate-700">Ruxsat bersangiz, ilova:</div>
              <ul className="grid gap-2">{PERMS.map(([I, t]) => <li key={t} className="flex items-center gap-2 text-sm"><I className="h-4 w-4 text-brand-600" />{t}</li>)}</ul>
            </div>
            <p className="mt-4 flex gap-2 text-xs text-slate-500"><ShieldCheck className="h-4 w-4 shrink-0 text-green-600" /><span>Parolingiz ilovaga berilmaydi. Ruxsatni istalgan payt Sozlamalar → «Ulangan ilovalar» dan bekor qilasiz. Javob <b>{req.redirectHost}</b> ga qaytariladi.</span></p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button variant="outline" onClick={() => decide(false)} loading={busy === 'no'} disabled={!!busy}><X className="h-4 w-4" /> Rad etish</Button>
              <Button onClick={() => decide(true)} loading={busy === 'yes'} disabled={!!busy}><Check className="h-4 w-4" /> Ruxsat berish</Button>
            </div>
          </>
        )}
      </Card>
    </main>
  );
}

export default function Page() {
  return <Suspense><Consent /></Suspense>;
}
