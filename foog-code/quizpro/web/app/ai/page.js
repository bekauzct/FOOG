'use client';
import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import clsx from 'clsx';
import { AlertTriangle, FileText, Sparkles, Type, Upload, Wand2, X } from 'lucide-react';
import AppShell from '@/components/AppShell';
import { Button, Card, Field, Input, Select, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { DIFFICULTIES, LANGUAGES, TIME_LIMITS } from '@/lib/constants';

const MAX_MB = 10;
const STEPS = ['Material tahlil qilinmoqda…', 'Savollar tuzilmoqda…', 'Javob variantlari tayyorlanmoqda…', 'Izohlar yozilmoqda…', 'Quiz saqlanmoqda…'];

function Generator() {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const fileRef = useRef(null);
  const [tab, setTab] = useState(params.get('tab') === 'file' ? 'file' : 'topic');
  const [form, setForm] = useState({ topic: '', language: 'uz', count: 10, difficulty: 'medium', timeLimit: 20 });
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => { api('/ai/status').then(setStatus).catch(() => {}); }, []);
  useEffect(() => {
    if (!loading) return;
    setStep(0);
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 2500);
    return () => clearInterval(t);
  }, [loading]);

  function pickFile(f) {
    setError('');
    if (!f) return;
    const ext = f.name.split('.').pop().toLowerCase();
    if (!['pdf', 'docx', 'txt'].includes(ext)) return setError('Faqat PDF, DOCX yoki TXT fayllar qabul qilinadi');
    if (f.size > MAX_MB * 1024 * 1024) return setError(`Fayl hajmi ${MAX_MB} MB dan oshmasligi kerak`);
    setFile(f);
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (tab === 'topic' && form.topic.trim().length < 3) return setError('Mavzuni kiriting (kamida 3 belgi)');
    if (tab === 'file' && !file) return setError('Faylni tanlang');
    const count = Number(form.count);
    if (!Number.isInteger(count) || count < 1 || count > 30) return setError('Savollar soni 1 dan 30 gacha boʻlishi kerak');

    const fd = new FormData();
    Object.entries(form).forEach(([k, v]) => fd.append(k, v));
    if (tab === 'file') fd.append('file', file);

    setLoading(true);
    try {
      const d = await api('/ai/generate', { method: 'POST', form: fd });
      if (d.generated < d.requested) toast(`${d.requested} ta oʻrniga ${d.generated} ta sifatli savol yaratildi`);
      else toast(`${d.generated} ta savol yaratildi!`);
      if (d.truncated) toast('Hujjat juda uzun — faqat birinchi qismi ishlatildi');
      router.push(`/quizzes/${d.quiz.id}`);
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  }

  return (
    <AppShell title="AI bilan quiz yaratish" subtitle="Mavzu yoki hujjatdan avtomatik savollar, javoblar va izohlar">
      <div className="mx-auto max-w-3xl">
        {status && !status.available && (
          <div className="mb-4 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span>AI uchun kalit yoʻq. <Link href="/settings" className="font-semibold underline">Sozlamalar → «AI kaliti»</Link> boʻlimida oʻz OpenAI yoki Claude kalitingizni kiriting.</span>
          </div>
        )}
        {status?.own && (
          <div className="mb-4 rounded-2xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">
            Oʻz kalitingiz ishlatiladi: <b>{status.own.provider === 'anthropic' ? 'Claude' : 'OpenAI'}</b> · {status.own.model}. <Link href="/settings" className="underline">Oʻzgartirish</Link>
          </div>
        )}
        {status?.mock && (
          <div className="mb-4 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-600">
            Test rejimi (AI_MOCK): namunaviy savollar yaratiladi.
          </div>
        )}
        <Card className="p-6 sm:p-8">
          <div className="mb-6 grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5">
            {[{ v: 'topic', l: 'Mavzu boʻyicha', icon: Type }, { v: 'file', l: 'Hujjatdan', icon: FileText }].map((t) => (
              <button key={t.v} type="button" onClick={() => setTab(t.v)}
                className={clsx('flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition', tab === t.v ? 'bg-white text-brand-700 shadow' : 'text-slate-600')}>
                <t.icon className="h-4 w-4" /> {t.l}
              </button>
            ))}
          </div>

          <form onSubmit={submit} className="space-y-5">
            {tab === 'topic' ? (
              <Field label="Mavzu" hint="Masalan: “Amir Temur davri”, “Fotosintez”, “Kvadrat tenglamalar”">
                <Input value={form.topic} onChange={set('topic')} maxLength={300} placeholder="Quiz mavzusini yozing…" autoFocus />
              </Field>
            ) : (
              <div>
                <div
                  onClick={() => fileRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => { e.preventDefault(); pickFile(e.dataTransfer.files[0]); }}
                  className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-brand-200 bg-brand-50/40 p-8 text-center transition hover:border-brand-400 hover:bg-brand-50"
                >
                  <Upload className="h-10 w-10 text-brand-500" />
                  <div className="mt-3 font-semibold">Faylni shu yerga tashlang yoki tanlang</div>
                  <div className="text-sm text-slate-500">PDF, DOCX, TXT · {MAX_MB} MB gacha</div>
                  <input ref={fileRef} type="file" accept=".pdf,.docx,.txt" hidden onChange={(e) => pickFile(e.target.files[0])} />
                </div>
                {file && (
                  <div className="mt-3 flex items-center gap-3 rounded-xl border border-slate-200 p-3">
                    <FileText className="h-6 w-6 text-brand-600" />
                    <div className="min-w-0 flex-1"><div className="truncate font-medium">{file.name}</div><div className="text-xs text-slate-500">{(file.size / 1024).toFixed(0)} KB</div></div>
                    <button type="button" onClick={() => setFile(null)} aria-label="Olib tashlash"><X className="h-5 w-5 text-slate-400" /></button>
                  </div>
                )}
                <Field label="Qoʻshimcha yoʻnalish (ixtiyoriy)">
                  <Input className="mt-1" value={form.topic} onChange={set('topic')} maxLength={300} placeholder="Masalan: faqat 2-bob boʻyicha" />
                </Field>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Til"><Select value={form.language} onChange={set('language')} options={LANGUAGES} /></Field>
              <Field label="Savollar soni"><Input type="number" min={1} max={30} value={form.count} onChange={set('count')} /></Field>
              <Field label="Qiyinlik darajasi"><Select value={form.difficulty} onChange={set('difficulty')} options={DIFFICULTIES} /></Field>
              <Field label="Har bir savol uchun vaqt">
                <Select value={form.timeLimit} onChange={set('timeLimit')} options={TIME_LIMITS.map((t) => ({ value: t, label: `${t} soniya` }))} />
              </Field>
            </div>

            {error && <div className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

            {loading ? (
              <div className="rounded-2xl bg-gradient-to-r from-violet-600 to-brand-600 p-5 text-white">
                <div className="flex items-center gap-3"><Wand2 className="h-6 w-6 animate-pulse" /><span className="font-semibold">{STEPS[step]}</span></div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/20">
                  <div className="h-full rounded-full bg-amber-300 transition-all duration-[2500ms]" style={{ width: `${((step + 1) / STEPS.length) * 95}%` }} />
                </div>
                <p className="mt-2 text-xs text-white/75">Bu odatda 10–40 soniya davom etadi.</p>
              </div>
            ) : (
              <Button type="submit" size="lg" className="w-full bg-gradient-to-r from-violet-600 to-brand-600" disabled={status && !status.available}>
                <Sparkles className="h-5 w-5" /> Savollarni yaratish
              </Button>
            )}
          </form>
        </Card>
        <p className="mt-4 text-center text-sm text-slate-500">Yaratilgan savollarni keyingi bosqichda tahrirlashingiz mumkin. AI xato qilishi mumkin — savollarni tekshirib chiqing.</p>
      </div>
    </AppShell>
  );
}

export default function Page() {
  return <Suspense><Generator /></Suspense>;
}
