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
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const toast = useToast();

  async function start() {
    setLoading(true);
    try {
      const { sessionId } = await api('/sessions', { method: 'POST', body: { quizId: quiz.id, mode } });
      router.push(`/host/${sessionId}`);
    } catch (e) {
      toast(e.message, 'error');
      setLoading(false);
    }
  }

  return (
    <Modal open={!!quiz} onClose={onClose} title="Oʻyin oʻtkazish">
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
      <Button className="mt-5 w-full" size="lg" onClick={start} loading={loading}>
        <Play className="h-5 w-5" /> PIN yaratish va lobbyni ochish
      </Button>
    </Modal>
  );
}
