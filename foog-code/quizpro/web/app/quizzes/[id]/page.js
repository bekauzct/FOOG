'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, Check, Copy, Lightbulb, Play, Plus, Save, Settings2, Trash2 } from 'lucide-react';
import AppShell from '@/components/AppShell';
import StartGameModal from '@/components/StartGameModal';
import { Shape } from '@/components/brand';
import { Button, Card, Field, Input, Modal, PageLoader, Select, Textarea, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { ANSWER_STYLES, DIFFICULTIES, LANGUAGES, POINT_OPTIONS, TIME_LIMITS } from '@/lib/constants';

const blankQuestion = (timeLimit = 20) => ({ text: '', options: ['', '', '', ''], correctIndex: 0, explanation: '', timeLimit, points: 1000 });

function validate(quiz) {
  if (!quiz.title.trim()) return { msg: 'Quiz nomini kiriting' };
  if (!quiz.questions.length) return { msg: 'Kamida bitta savol qoʻshing' };
  for (const [i, q] of quiz.questions.entries()) {
    if (!q.text.trim()) return { msg: `${i + 1}-savol matni boʻsh`, index: i };
    if (q.options.some((o) => !o.trim())) return { msg: `${i + 1}-savolda barcha 4 variantni toʻldiring`, index: i };
    if (new Set(q.options.map((o) => o.trim().toLowerCase())).size !== 4) return { msg: `${i + 1}-savolda variantlar takrorlanmasligi kerak`, index: i };
  }
  return null;
}

export default function Editor() {
  const { id } = useParams();
  const isNew = id === 'new';
  const router = useRouter();
  const toast = useToast();
  const [quiz, setQuiz] = useState(null);
  const [sel, setSel] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [settings, setSettings] = useState(false);
  const [play, setPlay] = useState(false);

  useEffect(() => {
    if (isNew) {
      setQuiz({ title: '', description: '', language: 'uz', difficulty: 'medium', questions: [blankQuestion()] });
      setSettings(true);
    } else {
      api(`/quizzes/${id}`).then((d) => setQuiz(d.quiz)).catch((e) => { toast(e.message, 'error'); router.replace('/quizzes'); });
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!dirty) return;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const update = useCallback((fn) => { setQuiz((q) => fn(structuredClone(q))); setDirty(true); }, []);
  const updateQ = (patch) => update((q) => { Object.assign(q.questions[sel], patch); return q; });

  async function save() {
    const err = validate(quiz);
    if (err) { toast(err.msg, 'error'); if (err.index !== undefined) setSel(err.index); else setSettings(true); return false; }
    setSaving(true);
    try {
      const body = {
        title: quiz.title, description: quiz.description, language: quiz.language, difficulty: quiz.difficulty,
        questions: quiz.questions.map(({ text, options, correctIndex, explanation, timeLimit, points }) => ({
          text, options, correctIndex, explanation, timeLimit: Number(timeLimit), points: Number(points),
        })),
      };
      const d = isNew ? await api('/quizzes', { method: 'POST', body }) : await api(`/quizzes/${id}`, { method: 'PUT', body });
      setQuiz(d.quiz);
      setDirty(false);
      toast('Saqlandi');
      if (isNew) router.replace(`/quizzes/${d.quiz.id}`);
      return d.quiz;
    } catch (e) {
      toast(e.message, 'error');
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function saveAndPlay() {
    const saved = dirty || isNew ? await save() : quiz;
    if (saved) setPlay(saved);
  }

  if (!quiz) return <AppShell title="Quiz muharriri"><PageLoader /></AppShell>;
  const q = quiz.questions[sel];

  const move = (dir) => update((x) => {
    const j = sel + dir;
    if (j < 0 || j >= x.questions.length) return x;
    [x.questions[sel], x.questions[j]] = [x.questions[j], x.questions[sel]];
    setSel(j);
    return x;
  });

  return (
    <AppShell title={quiz.title || 'Yangi quiz'} subtitle={`${quiz.questions.length} ta savol${dirty ? ' · saqlanmagan oʻzgarishlar' : ''}`}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={() => setSettings(true)}><Settings2 className="h-4 w-4" /> Sozlamalar</Button>
        <div className="flex-1" />
        <Button variant="outline" onClick={save} loading={saving}><Save className="h-4 w-4" /> Saqlash</Button>
        <Button onClick={saveAndPlay} disabled={saving}><Play className="h-4 w-4" /> Oʻyin oʻtkazish</Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        {/* Question list */}
        <Card className="max-h-[calc(100vh-220px)] overflow-y-auto p-3 scrollbar-thin">
          <div className="space-y-2">
            {quiz.questions.map((x, i) => (
              <button key={i} onClick={() => setSel(i)}
                className={clsx('w-full rounded-xl border-2 p-3 text-left transition', i === sel ? 'border-brand-600 bg-brand-50' : 'border-transparent bg-slate-50 hover:bg-slate-100')}>
                <div className="text-xs font-semibold text-slate-500">{i + 1}-savol · {x.timeLimit}s</div>
                <div className="line-clamp-2 text-sm font-medium">{x.text || <span className="text-slate-400">Savol matni…</span>}</div>
                <div className="mt-2 grid grid-cols-4 gap-1">
                  {ANSWER_STYLES.map((s, k) => <div key={k} className={clsx('h-1.5 rounded', k === x.correctIndex ? s.bg : 'bg-slate-200')} />)}
                </div>
              </button>
            ))}
          </div>
          <Button variant="outline" className="mt-3 w-full" onClick={() => { update((x) => { x.questions.push(blankQuestion(q?.timeLimit)); return x; }); setSel(quiz.questions.length); }} disabled={quiz.questions.length >= 100}>
            <Plus className="h-4 w-4" /> Savol qoʻshish
          </Button>
        </Card>

        {/* Question editor */}
        {q && (
          <div className="space-y-4">
            <Card className="p-5">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-500">{sel + 1}-savol</span>
                <div className="flex-1" />
                <Button size="sm" variant="ghost" onClick={() => move(-1)} disabled={sel === 0} aria-label="Yuqoriga"><ArrowUp className="h-4 w-4" /></Button>
                <Button size="sm" variant="ghost" onClick={() => move(1)} disabled={sel === quiz.questions.length - 1} aria-label="Pastga"><ArrowDown className="h-4 w-4" /></Button>
                <Button size="sm" variant="ghost" onClick={() => { update((x) => { x.questions.splice(sel + 1, 0, structuredClone(q)); return x; }); setSel(sel + 1); }} aria-label="Nusxa"><Copy className="h-4 w-4" /></Button>
                <Button size="sm" variant="ghost" disabled={quiz.questions.length === 1}
                  onClick={() => { update((x) => { x.questions.splice(sel, 1); return x; }); setSel(Math.max(0, sel - 1)); }} aria-label="Oʻchirish">
                  <Trash2 className="h-4 w-4 text-red-500" />
                </Button>
              </div>
              <Textarea rows={2} maxLength={500} value={q.text} onChange={(e) => updateQ({ text: e.target.value })}
                placeholder="Savol matnini kiriting…" className="text-center text-lg font-semibold" />
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {q.options.map((opt, k) => (
                  <div key={k} className={clsx('flex items-center gap-2 rounded-xl p-2 pl-3 transition', ANSWER_STYLES[k].bg, k === q.correctIndex && 'ring-4 ring-green-400 ring-offset-2')}>
                    <Shape index={k} className="h-6 w-6 shrink-0" />
                    <input value={opt} maxLength={200} onChange={(e) => updateQ({ options: q.options.map((o, j) => (j === k ? e.target.value : o)) })}
                      placeholder={`${ANSWER_STYLES[k].letter} javob`}
                      className="min-w-0 flex-1 rounded-lg bg-white/15 px-3 py-2.5 font-semibold text-white outline-none placeholder:text-white/70 focus:bg-white/25" />
                    <button onClick={() => updateQ({ correctIndex: k })} aria-label="Toʻgʻri javob deb belgilash"
                      className={clsx('flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 border-white transition', k === q.correctIndex ? 'bg-green-500' : 'bg-white/10 hover:bg-white/30')}>
                      {k === q.correctIndex && <Check className="h-5 w-5 text-white" />}
                    </button>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">Toʻgʻri javobni ✓ belgisi bilan belgilang.</p>
            </Card>

            <Card className="grid gap-4 p-5 sm:grid-cols-2">
              <Field label="Vaqt"><Select value={q.timeLimit} onChange={(e) => updateQ({ timeLimit: Number(e.target.value) })} options={TIME_LIMITS.map((t) => ({ value: t, label: `${t} soniya` }))} /></Field>
              <Field label="Ball"><Select value={q.points} onChange={(e) => updateQ({ points: Number(e.target.value) })} options={POINT_OPTIONS} /></Field>
              <div className="sm:col-span-2">
                <Field label={<span className="flex items-center gap-1"><Lightbulb className="h-4 w-4 text-amber-500" /> Izoh (javobdan keyin koʻrsatiladi)</span>}>
                  <Textarea rows={2} maxLength={1000} value={q.explanation} onChange={(e) => updateQ({ explanation: e.target.value })} placeholder="Nega bu javob toʻgʻri?" />
                </Field>
              </div>
            </Card>
          </div>
        )}
      </div>

      <Modal open={settings} onClose={() => setSettings(false)} title="Quiz sozlamalari">
        <div className="space-y-4">
          <Field label="Nomi"><Input value={quiz.title} maxLength={150} onChange={(e) => update((x) => ({ ...x, title: e.target.value }))} placeholder="Masalan: Oʻzbekiston tarixi" autoFocus /></Field>
          <Field label="Tavsif"><Textarea rows={2} maxLength={1000} value={quiz.description} onChange={(e) => update((x) => ({ ...x, description: e.target.value }))} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Til"><Select value={quiz.language} onChange={(e) => update((x) => ({ ...x, language: e.target.value }))} options={LANGUAGES} /></Field>
            <Field label="Qiyinlik"><Select value={quiz.difficulty} onChange={(e) => update((x) => ({ ...x, difficulty: e.target.value }))} options={DIFFICULTIES} /></Field>
          </div>
          <Button className="w-full" onClick={() => setSettings(false)}>Tayyor</Button>
        </div>
      </Modal>
      {play && <StartGameModal quiz={play} onClose={() => setPlay(false)} />}
    </AppShell>
  );
}
