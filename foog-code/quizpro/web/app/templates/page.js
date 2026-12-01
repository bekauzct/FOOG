'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, Plus } from 'lucide-react';
import AppShell from '@/components/AppShell';
import { Badge, Button, Card, Modal, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { DIFFICULTIES, LANGUAGES, label } from '@/lib/constants';
import { TEMPLATES } from '@/lib/templates';

export default function Templates() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState(null);

  async function use(t) {
    setBusy(t.key);
    try {
      const { key, icon, color, ...body } = t; // eslint-disable-line no-unused-vars
      const d = await api('/quizzes', { method: 'POST', body: { ...body, source: 'manual' } });
      toast('Shablon quizlaringizga qoʻshildi');
      router.push(`/quizzes/${d.quiz.id}`);
    } catch (e) { toast(e.message, 'error'); setBusy(''); }
  }

  return (
    <AppShell title="Shablonlar" subtitle="Tayyor quizlardan foydalaning va oʻzingizga moslang">
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
        {TEMPLATES.map((t) => (
          <Card key={t.key} className="flex flex-col overflow-hidden">
            <div className={`flex h-28 items-center justify-center bg-gradient-to-br text-5xl ${t.color}`}>{t.icon}</div>
            <div className="flex flex-1 flex-col p-5">
              <div className="mb-2 flex gap-1.5"><Badge color="blue">{label(LANGUAGES, t.language)}</Badge><Badge color="amber">{label(DIFFICULTIES, t.difficulty)}</Badge></div>
              <h3 className="font-bold">{t.title}</h3>
              <p className="mt-1 flex-1 text-sm text-slate-500">{t.description}</p>
              <div className="mt-1 text-xs text-slate-400">{t.questions.length} savol</div>
              <div className="mt-4 flex gap-2">
                <Button className="flex-1" onClick={() => use(t)} loading={busy === t.key}><Plus className="h-4 w-4" /> Ishlatish</Button>
                <Button variant="outline" onClick={() => setPreview(t)} aria-label="Koʻrish"><Eye className="h-4 w-4" /></Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview?.title} wide>
        <ol className="max-h-[60vh] space-y-3 overflow-y-auto text-sm scrollbar-thin">
          {preview?.questions.map((q, i) => (
            <li key={i} className="rounded-xl border border-slate-100 p-3">
              <div className="font-semibold">{i + 1}. {q.text}</div>
              <div className="mt-1 text-green-700">✓ {q.options[q.correctIndex]}</div>
            </li>
          ))}
        </ol>
      </Modal>
    </AppShell>
  );
}
