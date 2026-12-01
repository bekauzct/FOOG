'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { Play } from 'lucide-react';
import { api } from '@/lib/api';
import { GAME_MODES } from '@/lib/constants';
import { Button, Modal, useToast } from './ui';

export default function StartGameModal({ quiz, onClose }) {
  const [mode, setMode] = useState('classic');
  const [auto, setAuto] = useState(true);
  const [pace, setPace] = useState('self');
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const toast = useToast();

  async function start() {
    setLoading(true);
    try {
      const { sessionId } = await api('/sessions', { method: 'POST', body: { quizId: quiz.id, mode, auto, pace } });
      router.push(`/host/${sessionId}`);
    } catch (e) {
      toast(e.message, 'error');
      setLoading(false);
    }
  }

  return (
    <Modal open={!!quiz} onClose={onClose} title="Oʻyin oʻtkazish">
      <div className="mb-4 grid grid-cols-2 gap-2">
        {[['self', 'Oʻz tezligida', 'Har kim javob berishi bilan keyingi savol chiqadi. Tugatgan natijalarni koʻradi.'], ['live', 'Hamma birga', 'Savollar ekranda, hamma bir vaqtda javob beradi.']].map(([v, t, d]) => (
          <button key={v} onClick={() => setPace(v)} className={clsx('rounded-xl border-2 p-3 text-left transition', pace === v ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-300')}>
            <div className="font-semibold text-slate-900">{t}</div>
            <div className="text-xs text-slate-500">{d}</div>
          </button>
        ))}
      </div>
      <p className="mb-4 text-sm text-slate-600">
        <span className="font-semibold text-slate-900">{quiz?.title}</span> — oʻyin rejimini tanlang:
      </p>
      <div className="space-y-2">
        {GAME_MODES.map((m) => (
          <button
            key={m.value}
            onClick={() => setMode(m.value)}
            className={clsx('w-full rounded-xl border-2 p-3 text-left transition', mode === m.value ? 'border-brand-600 bg-brand-50' : 'border-slate-200 hover:border-slate-300')}
          >
            <div className="font-semibold text-slate-900">{m.label}</div>
            <div className="text-sm text-slate-500">{m.desc}</div>
          </button>
        ))}
      </div>
      {pace === 'live' && <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border-2 border-slate-200 p-3">
        <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} className="mt-1 h-4 w-4 accent-brand-600" />
        <span><span className="block font-semibold text-slate-900">Avtomatik o‘tish</span><span className="block text-sm text-slate-500">Vaqt tugasa yoki hamma javob bersa – javob ko‘rsatiladi va o‘yin o‘zi keyingi savolga o‘tadi (oraliq reytingsiz). O‘yin paytida ham o‘chirsa bo‘ladi.</span></span>
      </label>}
      <Button className="mt-5 w-full" size="lg" onClick={start} loading={loading}>
        <Play className="h-5 w-5" /> PIN yaratish va lobbyni ochish
      </Button>
    </Modal>
  );
}
