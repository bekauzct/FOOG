'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import clsx from 'clsx';
import { Check, Flame, Loader2, Trophy, WifiOff, X } from 'lucide-react';
import { Shape } from '@/components/brand';
import { Confetti, Leaderboard, MuteButton, StartCountdown, TimerBar, useCountdown } from '@/components/game';
import { Button } from '@/components/ui';
import { AutoNext, LiveStandings, RacePanel } from '@/components/race';
import { createSocket, emitAck } from '@/lib/socket';
import { play } from '@/lib/sound';
import { ANSWER_STYLES } from '@/lib/constants';

const KEY = 'qp_player';

function QuestionScreen({ q, socket, selected, onAnswer }) {
  const ms = useCountdown(socket, q.endsAt, { onTick: (s) => s <= 3 && s > 0 && selected === null && play('tick') });
  const expired = ms <= 0;
  if (selected !== null || expired) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center text-white">
        {selected !== null ? (
          <>
            <div className={clsx(ANSWER_STYLES[selected].bg, 'flex h-24 w-24 animate-pop items-center justify-center rounded-3xl shadow-2xl')}><Shape index={selected} className="h-12 w-12" /></div>
            <div className="text-2xl font-bold">Javob qabul qilindi!</div>
          </>
        ) : <div className="text-2xl font-bold">Vaqt tugadi ⏰</div>}
        <div className="flex items-center gap-2 text-white/80"><Loader2 className="h-5 w-5 animate-spin" /> Natija kutilmoqda…</div>
      </div>
    );
  }
  return (
    <div className="flex flex-1 flex-col gap-3 p-3 sm:p-6">
      <TimerBar ms={ms} total={q.timeLimit} />
      <div className="flex items-center justify-between text-sm font-semibold text-white/85">
        <span>{q.index + 1} / {q.total}</span><span>{Math.ceil(ms / 1000)} s</span>
      </div>
      <div className="rounded-2xl bg-white p-4 text-center text-lg font-bold text-slate-900 shadow-xl sm:text-2xl">{q.text}</div>
      <div className="grid flex-1 grid-cols-2 gap-3">
        {q.options.map((o, i) => (
          <button key={i} onClick={() => onAnswer(i)}
            className={clsx(ANSWER_STYLES[i].bg, 'flex animate-pop flex-col items-center justify-center gap-2 rounded-2xl p-3 text-base font-bold text-white shadow-lg transition active:scale-95 sm:text-xl')}
            style={{ animationDelay: `${i * 60}ms` }}>
            <Shape index={i} className="h-10 w-10 sm:h-14 sm:w-14" />
            <span className="line-clamp-3">{o}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** O'z tezligida: oldingi javob natijasi – qisqa, tepada */
function AnswerFlash({ f, onDone }) {
  useEffect(() => { const t = setTimeout(onDone, 1600); return () => clearTimeout(t); }, [onDone]);
  return (
    <div className={clsx('mx-3 mb-1 flex animate-pop items-center justify-between gap-2 rounded-xl px-4 py-2 font-bold text-white shadow-lg', f.correct ? 'bg-green-600' : 'bg-red-600')}>
      <span className="flex items-center gap-2">{f.correct ? <Check className="h-5 w-5" /> : <X className="h-5 w-5" />}{f.correct ? 'Toʻgʻri!' : f.timeout ? 'Vaqt tugadi' : 'Notoʻgʻri'}</span>
      {f.correct ? <span>+{f.points}</span> : f.correctAnswer ? <span className="truncate text-sm font-semibold">Javob: {f.correctAnswer}</span> : null}
    </div>
  );
}

export default function PlayPage() {
  const router = useRouter();
  const socketRef = useRef(null);
  const [me, setMe] = useState(null);
  const [phase, setPhase] = useState('connecting');
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(null);
  const [question, setQuestion] = useState(null);
  const [selected, setSelected] = useState(null);
  const [result, setResult] = useState(null);
  const [board, setBoard] = useState(null);
  const [final, setFinal] = useState(null);
  const [hostOnline, setHostOnline] = useState(true);
  const [online, setOnline] = useState(true);
  const [count, setCount] = useState(0);
  const [race, setRace] = useState(null);
  const [autoAt, setAutoAt] = useState(null);
  const [standings, setStandings] = useState(null);
  const [flash, setFlash] = useState(null);

  useEffect(() => {
    const stored = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (!stored?.pin) { router.replace('/join'); return; }
    const socket = createSocket();
    socketRef.current = socket;

    const applyState = (s) => {
      setMe({ playerId: s.playerId, nickname: s.nickname, score: s.score, rank: s.rank, title: s.title });
      setHostOnline(s.hostConnected);
      setRace(s.race);
      setAutoAt(s.auto ? s.autoNextAt : null);
      if (s.selfFinished) { setStandings(s.selfFinished); setPhase('standings'); }
      else if (s.phase === 'running' && s.question) { setQuestion(s.question); setSelected(null); setPhase('question'); }
      else if (s.phase === 'question' && s.question) { setQuestion(s.question); setSelected(s.answered); setPhase('question'); }
      else if (s.phase === 'reveal' && s.result) { setResult(s.result); setPhase('result'); }
      else if (s.phase === 'finished' && s.final) { setFinal({ ...s.final, me: { rank: s.rank, score: s.score } }); setPhase('finished'); }
      else setPhase(s.phase === 'starting' ? 'lobby' : s.phase);
    };

    socket.on('connect', async () => {
      setOnline(true);
      const cur = JSON.parse(sessionStorage.getItem(KEY) || 'null');
      if (cur.playerId) {
        const r = await emitAck(socket, 'player:rejoin', { pin: cur.pin, playerId: cur.playerId, token: cur.token });
        if (r.ok) return applyState(r.state);
        sessionStorage.removeItem(KEY);
        setError(r.error || 'Oʻyinga qayta ulanib boʻlmadi');
        return setPhase('error');
      }
      const r = await emitAck(socket, 'player:join', { pin: cur.pin, nickname: cur.nickname });
      if (r.error) { sessionStorage.removeItem(KEY); setError(r.error); return setPhase('error'); }
      sessionStorage.setItem(KEY, JSON.stringify({ ...cur, playerId: r.state.playerId, token: r.token }));
      play('join');
      applyState(r.state);
    });
    socket.on('disconnect', () => setOnline(false));
    socket.on('lobby:update', (d) => setCount(d.count));
    socket.on('host:status', (d) => setHostOnline(d.connected));
    socket.on('game:starting', (d) => { setStarting(d.startsAt); setPhase('starting'); play('start'); });
    // O'z tezligida keyingi savol javobdan keyin darhol keladi; oldingi javob natijasi (last) qisqa ko'rsatiladi
    const showLast = (last) => {
      if (!last) return;
      setFlash({ ...last, key: Date.now() });
      play(last.correct ? 'correct' : last.timeout ? 'timeup' : 'wrong');
      if (navigator.vibrate) navigator.vibrate(last.correct ? [30, 30, 30] : 200);
    };
    socket.on('game:question', (q) => {
      setQuestion(q); setSelected(null); setResult(null); setPhase('question');
      if (q.self) { setMe((m) => (m ? { ...m, score: q.score, rank: q.rank } : m)); if (q.last) showLast(q.last); else play('question'); }
      else { play('question'); if (navigator.vibrate) navigator.vibrate(60); }
    });
    socket.on('self:finished', (s) => { showLast(s.last); setStandings(s); setMe((m) => (m ? { ...m, score: s.score } : m)); setPhase('standings'); play('victory'); });
    socket.on('self:standings', setStandings);
    socket.on('game:race', setRace);
    socket.on('game:auto', (a) => setAutoAt(a.auto ? a.autoNextAt : null));
    socket.on('game:result', (r) => {
      setResult(r);
      setAutoAt(r.autoNextAt ?? null);
      setMe((m) => ({ ...m, score: r.score, rank: r.rank }));
      setPhase('result');
      play(r.correct ? 'correct' : r.answered ? 'wrong' : 'timeup');
      if (navigator.vibrate) navigator.vibrate(r.correct ? [40, 40, 40] : 250);
    });
    socket.on('game:leaderboard', (b) => { setBoard(b); setAutoAt(b.autoNextAt ?? null); setPhase('leaderboard'); });
    socket.on('game:finished', (f) => { setFinal(f); setPhase('finished'); play('victory'); sessionStorage.removeItem(KEY); });
    socket.on('game:kicked', () => { setPhase('kicked'); sessionStorage.removeItem(KEY); });
    socket.on('game:aborted', () => { setPhase('aborted'); sessionStorage.removeItem(KEY); });
    return () => socket.close();
  }, [router]);

  async function answer(i) {
    if (selected !== null) return;
    setSelected(i);
    play('click');
    const r = await emitAck(socketRef.current, 'player:answer', { index: i });
    if (r?.error && r.error !== 'Siz allaqachon javob berdingiz') setSelected(null);
  }

  const bgClass = phase === 'result' && result ? (result.correct ? 'bg-green-600' : 'bg-red-600') : 'game-bg';

  return (
    <div className={clsx('flex min-h-[100dvh] flex-col transition-colors duration-500', bgClass)}>
      <Confetti active={phase === 'finished' && final?.me?.rank <= 3} />
      <header className="flex items-center gap-2 px-4 py-3 text-white">
        <span className="max-w-[45%] truncate rounded-full bg-white/15 px-3 py-1 font-bold">{me?.nickname ?? '…'}</span>
        <div className="flex-1" />
        {me && <span className="rounded-full bg-white px-3 py-1 font-extrabold text-slate-900">{me.score.toLocaleString('ru-RU')}</span>}
        <MuteButton />
      </header>
      {(!online || !hostOnline) && !['finished', 'error', 'kicked', 'aborted'].includes(phase) && (
        <div className="mx-4 flex items-center gap-2 rounded-xl bg-black/30 px-3 py-2 text-sm text-white">
          <WifiOff className="h-4 w-4" /> {!online ? 'Aloqa uzildi, qayta ulanmoqda…' : 'Boshlovchi aloqani yoʻqotdi, kuting…'}
        </div>
      )}

      {['question', 'result', 'leaderboard', 'finished', 'standings'].includes(phase) && race && (
        <div className="px-3 pb-1"><RacePanel race={race} meId={me?.playerId} compact /></div>
      )}
      {flash && phase !== 'finished' && <AnswerFlash key={flash.key} f={flash} onDone={() => setFlash(null)} />}

      {phase === 'standings' && standings && (
        <div className="flex flex-1 flex-col items-center gap-4 p-4">
          <div className="rounded-2xl bg-white/15 px-6 py-3 text-center text-white">
            <div className="text-sm text-white/80">Siz tugatdingiz! Sizning oʻrningiz</div>
            <div className="text-5xl font-extrabold">{standings.me?.place ?? '—'}</div>
            <div className="font-semibold">{(standings.me?.score ?? me?.score ?? 0).toLocaleString('ru-RU')} ball</div>
          </div>
          <LiveStandings s={standings} meId={me?.playerId} />
        </div>
      )}

      {phase === 'connecting' && <div className="flex flex-1 items-center justify-center"><Loader2 className="h-10 w-10 animate-spin text-white" /></div>}

      {phase === 'lobby' && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center text-white">
          <div className="animate-float text-6xl">🎮</div>
          <div className="text-3xl font-extrabold">Siz oʻyindasiz!</div>
          <div className="text-lg text-white/85">Ismingizni ekranda koʻryapsizmi?</div>
          <div className="text-white/70">{me?.title}{count ? ` · ${count} ishtirokchi` : ''}</div>
          <div className="mt-4 flex items-center gap-2 text-white/80"><Loader2 className="h-5 w-5 animate-spin" /> Boshlovchi oʻyinni boshlashini kuting</div>
        </div>
      )}

      {phase === 'starting' && <StartCountdown socket={socketRef.current} startsAt={starting} title={me?.title} />}
      {phase === 'question' && question && <QuestionScreen q={question} socket={socketRef.current} selected={selected} onAnswer={answer} />}

      {phase === 'result' && result && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center text-white">
          <div className={clsx('flex h-28 w-28 items-center justify-center rounded-full bg-white/20', result.correct ? 'animate-pop' : 'animate-shake')}>
            {result.correct ? <Check className="h-16 w-16" strokeWidth={3} /> : <X className="h-16 w-16" strokeWidth={3} />}
          </div>
          <div className="text-4xl font-extrabold">{result.correct ? 'Toʻgʻri!' : result.answered ? 'Notoʻgʻri' : 'Vaqt tugadi'}</div>
          {result.correct && result.streak >= 2 && (
            <div className="flex animate-pop items-center gap-1 rounded-full bg-orange-500 px-4 py-1.5 font-bold"><Flame className="h-5 w-5" /> {result.streak} ta ketma-ket!</div>
          )}
          <div className="rounded-2xl bg-black/20 px-6 py-3 text-2xl font-extrabold">+{result.points}</div>
          {!result.correct && (
            <div className="max-w-sm rounded-2xl bg-white/15 p-3 text-sm">Toʻgʻri javob: <b>{result.correctAnswer}</b></div>
          )}
          {result.explanation && <div className="max-w-sm text-sm text-white/85">{result.explanation}</div>}
          <div className="text-lg font-semibold text-white/90">Siz {result.rank}-oʻrindasiz</div>
          <AutoNext socket={socketRef.current} at={autoAt} label={result.isLast ? 'Yakun' : 'Reyting'} />
        </div>
      )}

      {phase === 'leaderboard' && board && (
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-4">
          <div className="rounded-2xl bg-white/15 p-4 text-center text-white">
            <div className="text-sm text-white/80">Sizning oʻrningiz</div>
            <div className="text-5xl font-extrabold">{board.me?.rank}</div>
            <div className="font-semibold">{board.me?.score.toLocaleString('ru-RU')} ball</div>
          </div>
          <Leaderboard rows={board.top} highlightId={me?.playerId} compact />
          {autoAt ? <div className="flex justify-center"><AutoNext socket={socketRef.current} at={autoAt} /></div> : <div className="flex items-center justify-center gap-2 text-white/80"><Loader2 className="h-4 w-4 animate-spin" /> Keyingi savol…</div>}
        </div>
      )}

      {phase === 'finished' && final && (
        <div className="flex flex-1 flex-col items-center justify-center gap-5 p-6 text-center text-white">
          <Trophy className={clsx('h-20 w-20 animate-pop', final.me?.rank === 1 ? 'text-amber-300' : 'text-white/80')} />
          <div className="text-xl font-semibold">Oʻyin tugadi!</div>
          <div className="text-6xl font-extrabold">{final.me?.rank}-oʻrin</div>
          <div className="text-xl font-bold">{final.me?.score?.toLocaleString('ru-RU')} ball</div>
          <div className="w-full max-w-sm"><Leaderboard rows={final.podium} highlightId={me?.playerId} compact /></div>
          <Link href="/join"><Button variant="yellow" size="lg">Yangi oʻyinga qoʻshilish</Button></Link>
        </div>
      )}

      {['kicked', 'aborted', 'error'].includes(phase) && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center text-white">
          <div className="text-2xl font-bold">
            {phase === 'kicked' ? 'Siz oʻyindan chiqarildingiz' : phase === 'aborted' ? 'Oʻyin bekor qilindi' : error}
          </div>
          <Link href="/join"><Button variant="yellow" size="lg">PIN kiritish</Button></Link>
        </div>
      )}
    </div>
  );
}
