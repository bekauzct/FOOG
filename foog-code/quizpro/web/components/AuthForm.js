'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { GraduationCap, Gamepad2 } from 'lucide-react';
import { Logo } from './brand';
import { Button, Card, Field, Input } from './ui';
import { homeFor, useAuth } from '@/lib/auth';

export default function AuthForm({ mode }) {
  const isRegister = mode === 'register';
  const { login, register } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'teacher' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (isRegister && form.password.length < 8) return setError('Parol kamida 8 belgidan iborat boʻlishi kerak');
    setLoading(true);
    try {
      const user = isRegister ? await register(form) : await login(form.email, form.password);
      const next = params.get('next');
      router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : homeFor(user));
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  return (
    <div className="hero-bg flex min-h-screen items-center justify-center p-4">
      <Card className="w-full max-w-md animate-pop p-8">
        <Link href="/" className="mb-6 flex justify-center"><Logo /></Link>
        <h1 className="text-center text-2xl font-extrabold">{isRegister ? 'Roʻyxatdan oʻtish' : 'Kabinetga kirish'}</h1>
        <form onSubmit={submit} className="mt-6 space-y-4">
          {isRegister && (
            <>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { v: 'teacher', l: 'Oʻqituvchi', d: 'Quiz yarataman', icon: GraduationCap },
                  { v: 'player', l: 'Oʻquvchi', d: 'Natijalarim saqlansin', icon: Gamepad2 },
                ].map((r) => (
                  <button type="button" key={r.v} onClick={() => setForm((f) => ({ ...f, role: r.v }))}
                    className={clsx('rounded-xl border-2 p-3 text-left transition', form.role === r.v ? 'border-brand-600 bg-brand-50' : 'border-slate-200')}>
                    <r.icon className="h-5 w-5 text-brand-600" />
                    <div className="mt-1 text-sm font-bold">{r.l}</div>
                    <div className="text-xs text-slate-500">{r.d}</div>
                  </button>
                ))}
              </div>
              <Field label="Ism familiya"><Input required minLength={2} maxLength={80} value={form.name} onChange={set('name')} placeholder="Abdulloh Ashurov" autoComplete="name" /></Field>
            </>
          )}
          <Field label="Email"><Input required type="email" value={form.email} onChange={set('email')} placeholder="siz@misol.uz" autoComplete="email" /></Field>
          <Field label="Parol" hint={isRegister ? 'Kamida 8 ta belgi' : undefined}>
            <Input required type="password" value={form.password} onChange={set('password')} autoComplete={isRegister ? 'new-password' : 'current-password'} />
          </Field>
          {error && <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
          <Button type="submit" size="lg" className="w-full" loading={loading}>{isRegister ? 'Hisob yaratish' : 'Kirish'}</Button>
        </form>
        <p className="mt-6 text-center text-sm text-slate-600">
          {isRegister ? 'Hisobingiz bormi? ' : 'Hisobingiz yoʻqmi? '}
          <Link href={isRegister ? '/login' : '/register'} className="font-semibold text-brand-600 hover:underline">
            {isRegister ? 'Kirish' : 'Roʻyxatdan oʻting'}
          </Link>
        </p>
        <p className="mt-2 text-center text-sm text-slate-500">
          Oʻyinga qoʻshilmoqchimisiz? <Link href="/join" className="font-semibold text-brand-600 hover:underline">PIN kiriting</Link>
        </p>
      </Card>
    </div>
  );
}
