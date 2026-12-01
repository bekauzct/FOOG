'use client';
// Ulashish: 1) o'quvchilarni o'yinga taklif qilish (havola Telegram / WhatsApp / SMS / boshqa ilovalar / QR orqali);
// 2) testning o'zini boshqa o'qituvchiga yuborish (sayt ichida yoki havola) – u nusxasini olib, xohlagan vaqtda o'tkazadi.
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import QRCode from 'qrcode';
import { Check, Copy, Link2, Mail, MessageSquare, Play, Send, Share2, UserPlus, Users } from 'lucide-react';
import { api, BASE_PATH } from '@/lib/api';
import { Button, Input, Modal, useToast } from './ui';

const abs = (path) => `${window.location.origin}${BASE_PATH}${path}`;
const isMobile = () => typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

/** Havola + matnni turli kanallarga yuborish tugmalari */
function ShareTargets({ url, text, title }) {
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState('');
  useEffect(() => { QRCode.toDataURL(url, { width: 220, margin: 1 }).then(setQr).catch(() => {}); }, [url]);
  const full = `${text}\n${url}`;
  const copy = async () => { try { await navigator.clipboard.writeText(full); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ruxsat yo'q */ } };
  const native = async () => { try { await navigator.share({ title, text, url }); } catch { /* bekor qilindi */ } };
  // SMS: iOS "&body=", Android "?body=" – ikkalasi ham ishlaydigan shakl
  const sms = `sms:${/iPhone|iPad|iPod/i.test(navigator.userAgent) ? '&' : '?'}body=${encodeURIComponent(full)}`;
  const targets = [
    ['Telegram', `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`, 'bg-sky-500', Send],
    ['WhatsApp', `https://wa.me/?text=${encodeURIComponent(full)}`, 'bg-green-500', MessageSquare],
    ['SMS', sms, 'bg-slate-700', MessageSquare],
    ['Email', `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(full)}`, 'bg-amber-500', Mail],
  ];
  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex min-w-0 gap-2">
        <code className="min-w-0 flex-1 truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">{url}</code>
        <Button variant="outline" onClick={copy}>{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? 'Nusxalandi' : 'Nusxa'}</Button>
      </div>
      <div className="grid grid-cols-4 gap-2">
        {targets.map(([name, href, bg, I]) => (
          <a key={name} href={href} target={name === 'SMS' || name === 'Email' ? undefined : '_blank'} rel="noopener noreferrer"
            className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 p-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
            <span className={clsx('flex h-9 w-9 items-center justify-center rounded-full text-white', bg)}><I className="h-4 w-4" /></span>{name}
          </a>
        ))}
      </div>
      {typeof navigator !== 'undefined' && navigator.share && (
        <Button variant="outline" onClick={native}><Share2 className="h-4 w-4" /> Boshqa ilovalar orqali…</Button>
      )}
      {qr && !isMobile() && (
        <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR kod" className="h-24 w-24 rounded-lg" />
          <span>Telefon kamerasi bilan skanerlang – havola darhol ochiladi.</span>
        </div>
      )}
    </div>
  );
}

function InviteTab({ quiz }) {
  const router = useRouter();
  const toast = useToast();
  const [pace, setPace] = useState('self');
  const [game, setGame] = useState(null);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try { setGame(await api('/sessions', { method: 'POST', body: { quizId: quiz.id, mode: 'classic', pace, auto: true } })); }
    catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  if (!game) {
    return (
      <div className="grid gap-3">
        <p className="text-sm text-slate-600">O‘yin ochiladi va qo‘shilish havolasi tayyorlanadi. Havolani bosgan odam ism yozib, darhol ishtirokchi bo‘ladi – ro‘yxatdan o‘tish shart emas.</p>
        <div className="grid grid-cols-2 gap-2">
          {[['self', 'O‘z tezligida', 'Har kim o‘zi yechadi'], ['live', 'Hamma birga', 'Ekran bo‘yicha']].map(([v, t, d]) => (
            <button key={v} onClick={() => setPace(v)} className={clsx('rounded-xl border-2 p-3 text-left', pace === v ? 'border-brand-600 bg-brand-50' : 'border-slate-200')}>
              <div className="font-semibold">{t}</div><div className="text-xs text-slate-500">{d}</div>
            </button>
          ))}
        </div>
        <Button size="lg" onClick={create} loading={busy}><Link2 className="h-5 w-5" /> Taklif havolasini yaratish</Button>
      </div>
    );
  }
  const url = abs(`/join?pin=${game.pin}`);
  return (
    <div className="grid gap-4">
      <div className="rounded-xl bg-brand-50 p-3 text-center"><div className="text-xs text-slate-500">O‘yin PIN kodi</div><div className="font-mono text-3xl font-extrabold tracking-widest text-brand-700">{game.pin}</div></div>
      <ShareTargets url={url} title={quiz.title} text={`📝 «${quiz.title}» testiga taklif qilinasiz! Qo‘shilish uchun havolani oching (PIN: ${game.pin}):`} />
      <p className="text-xs text-slate-500">Ishtirokchilar lobbyda kutadi. O‘yin ekranini oching va hamma qo‘shilgach «Boshlash»ni bosing.</p>
      <Button onClick={() => router.push(`/host/${game.sessionId}`)}><Play className="h-4 w-4" /> O‘yin ekranini ochish</Button>
    </div>
  );
}

function TeacherTab({ quiz }) {
  const toast = useToast();
  const [link, setLink] = useState(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [sent, setSent] = useState({});
  const [note, setNote] = useState('');
  useEffect(() => { api(`/quizzes/${quiz.id}/share-link`, { method: 'POST' }).then((d) => setLink(d.url)).catch((e) => toast(e.message, 'error')); }, [quiz.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => api(`/shares/teachers?q=${encodeURIComponent(q.trim())}`).then((d) => setFound(d.teachers)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q]);
  const send = async (u) => {
    try { await api(`/quizzes/${quiz.id}/send`, { method: 'POST', body: { userId: u.id, note: note.trim() || undefined } }); setSent((s) => ({ ...s, [u.id]: true })); toast(`${u.name} ga yuborildi`); }
    catch (e) { toast(e.message, 'error'); }
  };
  return (
    <div className="grid gap-5">
      <div>
        <div className="mb-1 font-semibold text-slate-900">QuizPro foydalanuvchisiga yuborish</div>
        <p className="mb-2 text-sm text-slate-500">Ism yoki to‘liq email bo‘yicha qidiring. Test uning «Quizlarim» sahifasiga keladi, qabul qilsa – nusxasini oladi.</p>
        <Input placeholder="Ism yoki email…" value={q} onChange={(e) => setQ(e.target.value)} />
        {found.length > 0 && (
          <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {found.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-2 p-2.5">
                <div className="min-w-0"><div className="truncate font-semibold">{u.name}</div><div className="text-xs text-slate-500">{u.email}</div></div>
                <Button size="sm" variant={sent[u.id] ? 'outline' : 'primary'} disabled={sent[u.id]} onClick={() => send(u)}>{sent[u.id] ? <><Check className="h-4 w-4" /> Yuborildi</> : <><UserPlus className="h-4 w-4" /> Yuborish</>}</Button>
              </li>
            ))}
          </ul>
        )}
        {q.trim().length >= 2 && !found.length && <p className="mt-2 text-sm text-slate-500">Topilmadi. Pastdagi havolani yuboring – u ro‘yxatdan o‘tib, testni oladi.</p>}
        <Input className="mt-2" placeholder="Izoh (ixtiyoriy): masalan, 7-sinf uchun" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      </div>
      <div>
        <div className="mb-2 font-semibold text-slate-900">Yoki havola orqali (Telegram, SMS…)</div>
        {link ? <ShareTargets url={link} title={quiz.title} text={`📚 Sizga «${quiz.title}» testini ulashdim (${quiz.questionCount ?? ''} savol). Nusxasini oling va o‘quvchilaringiz bilan o‘tkazing:`} /> : <div className="text-sm text-slate-500">Tayyorlanmoqda…</div>}
      </div>
    </div>
  );
}

export default function ShareModal({ quiz, onClose }) {
  const [tab, setTab] = useState('invite');
  if (!quiz) return null;
  return (
    <Modal open={!!quiz} onClose={onClose} title={`Ulashish: ${quiz.title}`} wide>
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
        {[['invite', 'O‘quvchilarni taklif qilish', Users], ['teacher', 'Testni yuborish', Send]].map(([v, t, I]) => (
          <button key={v} onClick={() => setTab(v)} className={clsx('flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-sm font-semibold', tab === v ? 'bg-white text-brand-700 shadow' : 'text-slate-600')}><I className="h-4 w-4" />{t}</button>
        ))}
      </div>
      <div className="max-h-[70vh] min-w-0 overflow-y-auto overflow-x-hidden pr-1">
        {tab === 'invite' ? <InviteTab quiz={quiz} /> : <TeacherTab quiz={quiz} />}
      </div>
    </Modal>
  );
}
