'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { Logo } from '@/components/brand';
import { Button } from '@/components/ui';
import { api } from '@/lib/api';

function Join() {
  const params = useSearchParams();
  const router = useRouter();
  const [pin, setPin] = useState((params.get('pin') || '').replace(/\D/g, '').slice(0, 6));
  const [game, setGame] = useState(null);
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function checkPin(e) {
    e?.preventDefault();
    setError('');
    if (!/^\d{6}$/.test(pin)) return setError('PIN 6 ta raqamdan iborat');
    setLoading(true);
    try {
      const g = await api(`/sessions/pin/${pin}`);
      if (g.locked) setError('Bu oʻyin hozircha yopiq');
      else setGame(g);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { if (pin.length === 6 && params.get('pin')) checkPin(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function enter(e) {
    e.preventDefault();
    const nick = nickname.trim();
    if (nick.length < 2 || nick.length > 20) return setError('Nik 2–20 belgidan iborat boʻlishi kerak');
    if (!/^[\p{L}\p{N} _.\-ʻʼ']+$/u.test(nick)) return setError('Nikda faqat harf, raqam va probel boʻlishi mumkin');
    const prev = JSON.parse(sessionStorage.getItem('qp_player') || 'null');
    if (!prev || prev.pin !== pin) sessionStorage.setItem('qp_player', JSON.stringify({ pin, nickname: nick }));
    router.push('/play');
  }

  return (
    <div className="game-bg flex min-h-screen flex-col items-center justify-center p-4">
      <Link href="/" className="mb-8"><Logo light subtitle={false} /></Link>
      <div className="w-full max-w-sm animate-pop rounded-3xl bg-white p-6 shadow-2xl">
        {!game ? (
          <form onSubmit={checkPin} className="space-y-3">
            <input
              value={pin}
              onChange={(e) => { setPin(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }}
              inputMode="numeric" autoFocus placeholder="Oʻyin PIN kodi" aria-label="Oʻyin PIN kodi"
              className="w-full rounded-xl border-2 border-slate-200 py-4 text-center text-2xl font-extrabold tracking-[.3em] outline-none placeholder:text-lg placeholder:font-semibold placeholder:tracking-normal focus:border-brand-500"
            />
            <Button type="submit" size="xl" className="w-full bg-slate-900 hover:bg-slate-800" loading={loading}>Kirish</Button>
          </form>
        ) : (
          <form onSubmit={enter} className="space-y-3">
            <button type="button" onClick={() => setGame(null)} className="flex items-center gap-1 text-sm text-slate-500"><ArrowLeft className="h-4 w-4" /> PIN {pin}</button>
            <div className="text-center"><div className="text-sm text-slate-500">Oʻyin</div><div className="text-lg font-bold">{game.title}</div></div>
            <input
              value={nickname} onChange={(e) => { setNickname(e.target.value); setError(''); }} maxLength={20} autoFocus
              placeholder="Nikingiz" aria-label="Nikingiz"
              className="w-full rounded-xl border-2 border-slate-200 py-4 text-center text-xl font-bold outline-none focus:border-brand-500"
            />
            <Button type="submit" size="xl" className="w-full bg-slate-900 hover:bg-slate-800">Tayyorman! <ArrowRight className="h-5 w-5" /></Button>
          </form>
        )}
        {error && <div className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-center text-sm font-medium text-red-700">{error}</div>}
      </div>
      <p className="mt-6 text-sm text-white/80">Roʻyxatdan oʻtish shart emas</p>
    </div>
  );
}

export default function Page() {
  return <Suspense><Join /></Suspense>;
}
