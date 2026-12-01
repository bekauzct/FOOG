'use client';
// Ulashilgan test havolasi: o'qituvchi testning nusxasini o'z «Quizlarim»iga oladi.
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Copy, Layers } from 'lucide-react';
import { Logo } from '@/components/brand';
import { Badge, Button, Card, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { DIFFICULTIES, LANGUAGES, label } from '@/lib/constants';

export default function SharedQuiz() {
  const { token } = useParams();
  const router = useRouter();
  const { user, loading } = useAuth();
  const [quiz, setQuiz] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api(`/shares/link/${token}`).then(setQuiz).catch((e) => setErr(e.message)); }, [token]);

  const take = async () => {
    if (!user) { router.push(`/register?next=${encodeURIComponent(`/s/${token}`)}`); return; }
    setBusy(true);
    try { const r = await api(`/shares/link/${token}/accept`, { method: 'POST' }); router.push(`/quizzes/${r.quizId}`); }
    catch (e) { setErr(e.message); setBusy(false); }
  };
  const teacher = user && (user.role === 'teacher' || user.role === 'admin');
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-600 to-violet-700 p-4">
      <Card className="w-full max-w-md p-7">
        <div className="mb-5 flex justify-center"><Logo /></div>
        {err ? <p className="text-center font-semibold text-red-600">{err}</p> : !quiz || loading ? <div className="flex justify-center py-8"><Spinner /></div> : (
          <>
            <div className="mb-2 flex justify-center gap-1.5"><Badge color="blue">{label(LANGUAGES, quiz.language)}</Badge><Badge color="amber">{label(DIFFICULTIES, quiz.difficulty)}</Badge></div>
            <h1 className="text-center text-2xl font-bold">{quiz.title}</h1>
            <p className="mt-1 flex items-center justify-center gap-1.5 text-sm text-slate-500"><Layers className="h-4 w-4" /> {quiz.questionCount} savol · ulashdi: {quiz.author}</p>
            {quiz.description && <p className="mt-3 text-center text-sm text-slate-600">{quiz.description}</p>}
            {user && !teacher ? (
              <p className="mt-6 text-center text-sm text-slate-600">Testni faqat o‘qituvchi hisobi bilan olish mumkin.</p>
            ) : (
              <>
                <Button size="lg" className="mt-6 w-full" onClick={take} loading={busy}><Copy className="h-5 w-5" /> {user ? 'Nusxasini «Quizlarim»ga olish' : 'Ro‘yxatdan o‘tib, testni olish'}</Button>
                <p className="mt-3 text-center text-xs text-slate-500">Nusxa sizniki bo‘ladi: tahrirlaysiz va xohlagan vaqtda o‘quvchilaringiz bilan o‘tkazasiz.{!user && <> Hisobingiz bormi? <a href="#" onClick={(e) => { e.preventDefault(); router.push(`/login?next=${encodeURIComponent(`/s/${token}`)}`); }} className="font-semibold text-brand-600">Kirish</a></>}</p>
              </>
            )}
          </>
        )}
      </Card>
    </main>
  );
}
