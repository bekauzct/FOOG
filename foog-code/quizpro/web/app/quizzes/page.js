'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, Inbox, Layers, Pencil, Play, Plus, Search, Share2, Sparkles, Trash2, X } from 'lucide-react';
import AppShell from '@/components/AppShell';
import StartGameModal from '@/components/StartGameModal';
import ShareModal from '@/components/ShareModal';
import { Badge, Button, Card, EmptyState, Input, Modal, PageLoader, useToast } from '@/components/ui';
import { api } from '@/lib/api';
import { DIFFICULTIES, LANGUAGES, fmtDate, label } from '@/lib/constants';

const SOURCE = { manual: ['Qoʻlda', 'slate'], ai_topic: ['AI · mavzu', 'purple'], ai_document: ['AI · hujjat', 'purple'] };

export default function Quizzes() {
  const [quizzes, setQuizzes] = useState(null);
  const [q, setQ] = useState('');
  const [play, setPlay] = useState(null);
  const [del, setDel] = useState(null);
  const [share, setShare] = useState(null);
  const [inbox, setInbox] = useState([]);
  const toast = useToast();
  const loadInbox = () => api('/shares/inbox').then((d) => setInbox(d.shares)).catch(() => {});
  useEffect(() => { loadInbox(); }, []);
  async function inboxAct(s, action) {
    try {
      await api(`/shares/${s.id}/${action}`, { method: 'POST' });
      toast(action === 'accept' ? 'Test «Quizlarim»ga qo‘shildi' : 'Rad etildi');
      loadInbox(); if (action === 'accept') load(q);
    } catch (e) { toast(e.message, 'error'); }
  }

  const load = (search = '') => api(`/quizzes?q=${encodeURIComponent(search)}`).then((d) => setQuizzes(d.quizzes)).catch((e) => toast(e.message, 'error'));
  useEffect(() => { const t = setTimeout(() => load(q), 250); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  async function duplicate(quiz) {
    try { await api(`/quizzes/${quiz.id}/duplicate`, { method: 'POST' }); toast('Nusxa yaratildi'); load(q); } catch (e) { toast(e.message, 'error'); }
  }
  async function remove() {
    try { await api(`/quizzes/${del.id}`, { method: 'DELETE' }); toast('Quiz oʻchirildi'); setDel(null); load(q); } catch (e) { toast(e.message, 'error'); }
  }

  return (
    <AppShell title="Quizlarim" subtitle="Quizlaringizni boshqaring va oʻyin oʻtkazing">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder="Quiz qidirish…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex gap-2">
          <Link href="/quizzes/new"><Button variant="outline"><Plus className="h-4 w-4" /> Qoʻlda yaratish</Button></Link>
          <Link href="/ai"><Button><Sparkles className="h-4 w-4" /> AI bilan yaratish</Button></Link>
        </div>
      </div>

      {inbox.length > 0 && (
        <Card className="mb-5 border-2 border-brand-200 p-4">
          <div className="mb-2 flex items-center gap-2 font-bold text-brand-700"><Inbox className="h-5 w-5" /> Sizga yuborilgan testlar ({inbox.length})</div>
          <ul className="divide-y divide-slate-100">
            {inbox.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="min-w-0"><div className="truncate font-semibold">{s.title}</div><div className="text-xs text-slate-500">{s.from_name} · {s.question_count} savol · {fmtDate(s.created_at)}{s.note ? ` · «${s.note}»` : ''}</div></div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => inboxAct(s, 'accept')}><Check className="h-4 w-4" /> Qabul qilish</Button>
                  <Button size="sm" variant="outline" onClick={() => inboxAct(s, 'decline')}><X className="h-4 w-4" /> Rad etish</Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {quizzes === null ? <PageLoader /> : quizzes.length === 0 ? (
        <Card>
          <EmptyState icon={Layers} title={q ? 'Hech narsa topilmadi' : 'Hali quizlar yoʻq'} text="AI yordamida bir necha soniyada birinchi quizingizni yarating."
            action={<Link href="/ai"><Button><Sparkles className="h-4 w-4" /> AI bilan quiz yaratish</Button></Link>} />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {quizzes.map((quiz, i) => (
            <Card key={quiz.id} className="flex animate-rise flex-col p-5" style={{ animationDelay: `${i * 40}ms` }}>
              <div className="mb-2 flex flex-wrap gap-1.5">
                <Badge color={SOURCE[quiz.source][1]}>{SOURCE[quiz.source][0]}</Badge>
                <Badge color="blue">{label(LANGUAGES, quiz.language)}</Badge>
                <Badge color="amber">{label(DIFFICULTIES, quiz.difficulty)}</Badge>
              </div>
              <Link href={`/quizzes/${quiz.id}`} className="line-clamp-2 text-lg font-bold hover:text-brand-600">{quiz.title}</Link>
              <div className="mt-1 text-sm text-slate-500">{quiz.questionCount} savol · {quiz.playCount} marta oʻynalgan · {fmtDate(quiz.updatedAt)}</div>
              <div className="mt-auto flex items-center gap-2 pt-4">
                <Button className="flex-1" onClick={() => setPlay(quiz)} disabled={!quiz.questionCount}><Play className="h-4 w-4" /> Oʻyin</Button>
                <Link href={`/quizzes/${quiz.id}`}><Button variant="outline" aria-label="Tahrirlash"><Pencil className="h-4 w-4" /></Button></Link>
                <Button variant="outline" onClick={() => setShare(quiz)} aria-label="Ulashish" title="Ulashish: o‘quvchilarni taklif qilish yoki testni yuborish" disabled={!quiz.questionCount}><Share2 className="h-4 w-4 text-brand-600" /></Button>
                <Button variant="outline" onClick={() => duplicate(quiz)} aria-label="Nusxa olish"><Copy className="h-4 w-4" /></Button>
                <Button variant="outline" onClick={() => setDel(quiz)} aria-label="Oʻchirish"><Trash2 className="h-4 w-4 text-red-500" /></Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {play && <StartGameModal quiz={play} onClose={() => setPlay(null)} />}
      {share && <ShareModal quiz={share} onClose={() => setShare(null)} />}
      <Modal open={!!del} onClose={() => setDel(null)} title="Quizni oʻchirish">
        <p className="text-slate-600">“{del?.title}” butunlay oʻchiriladi. Oʻtkazilgan oʻyinlar natijalari saqlanib qoladi.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setDel(null)}>Bekor qilish</Button>
          <Button variant="danger" onClick={remove}>Oʻchirish</Button>
        </div>
      </Modal>
    </AppShell>
  );
}
