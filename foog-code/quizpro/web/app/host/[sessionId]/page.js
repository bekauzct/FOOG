'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import clsx from 'clsx';
import { BarChart3, Check, Lock, Maximize, Play, SkipForward, Unlock, Users, X } from 'lucide-react';
import { Logo, Shape } from '@/components/brand';
import { Confetti, Leaderboard, MuteButton, Podium, StartCountdown, TimerRing, useCountdown } from '@/components/game';
import { AutoNext, LiveStandings, RacePanel } from '@/components/race';
import { Button, PageLoader, useToast } from '@/components/ui';
import { useRequireRole } from '@/lib/auth';
import { createSocket, emitAck } from '@/lib/socket';
import { play } from '@/lib/sound';
import { ANSWER_STYLES, GAME_MODES, label } from '@/lib/constants';

function Lobby({ game, socket, act }) {
  const [qr, setQr] = useState('');
  const joinUrl = typeof window !== 'undefined' ? `${window.location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/join?pin=${game.pin}` : '';
  useEffect(() => { QRCode.toDataURL(joinUrl, { width: 320, margin: 1 }).then(setQr); }, [joinUrl]);

  return (
    <div className="flex flex-1 flex-col gap-6 p-4 sm:p-8">
      <div className="grid gap-6 lg:grid-cols-[1fr_auto]">
        <div className="flex flex-col items-center justify-center rounded-3xl bg-white p-6 text-center shadow-2xl">
          <div className="text-lg font-semibold text-slate-500">Qoʻshilish uchun: <b className="text-slate-900">{joinUrl.replace(/^https?:\/\//, '').replace(/\?.*/, '')}</b></div>
          <div className="mt-2 text-lg font-semibold text-slate-500">Oʻyin PIN kodi:</div>
          <div className="mt-1 select-all font-mono text-6xl font-extrabold tracking-[.15em] text-slate-900 sm:text-8xl">{game.pin.slice(0, 3)} {game.pin.slice(3)}</div>
          <div className="mt-3 text-slate-500">{game.title} · {label(GAME_MODES, game.mode)} rejimi · {game.totalQuestions} savol</div>
        </div>
        <div className="flex items-center justify-center rounded-3xl bg-white p-4 shadow-2xl">
          {qr ? <img src={qr} alt="Qoʻshilish QR kodi" className="h-56 w-56" /> : <div className="h-56 w-56" />}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded-2xl bg-white/15 px-4 py-2 text-xl font-bold text-white backdrop-blur">
          <Users className="h-6 w-6" /> {game.players.length}
        </div>
        <div className="flex-1" />
        <Button variant="glass" onClick={() => act('host:lock', { locked: !game.locked })}>
          {game.locked ? <><Lock className="h-4 w-4" /> Yopiq</> : <><Unlock className="h-4 w-4" /> Ochiq</>}
        </Button>
        <Button variant="yellow" size="lg" onClick={() => act('host:start')} disabled={!game.players.length}>
          <Play className="h-5 w-5" /> Boshlash
        </Button>
      </div>

      <div className="flex flex-1 flex-wrap content-start justify-center gap-3">
        {game.players.length === 0 && <div className="mt-10 animate-pulse text-2xl font-semibold text-white/80">Ishtirokchilar kutilmoqda…</div>}
        {game.players.map((p) => (
          <button key={p.id} onClick={() => act('host:kick', { playerId: p.id })} title="Chiqarib yuborish"
            className={clsx('group flex animate-pop items-center gap-2 rounded-xl bg-white px-4 py-2 text-lg font-bold text-slate-900 shadow-lg transition hover:bg-red-50 hover:line-through', !p.connected && 'opacity-50')}>
            {p.nickname}<X className="h-4 w-4 text-red-500 opacity-0 transition group-hover:opacity-100" />
          </button>
        ))}
      </div>
    </div>
  );
}

function QuestionView({ q, socket, answered, act }) {
  const ms = useCountdown(socket, q.endsAt, { onTick: (s) => s <= 5 && s > 0 && play(s <= 3 ? 'urgent' : 'tick') });
  return (
    <div className="flex flex-1 flex-col gap-4 p-4 sm:p-8">
      <div className="rounded-3xl bg-white p-6 text-center text-2xl font-extrabold text-slate-900 shadow-2xl sm:text-4xl">{q.text}</div>
      <div className="flex flex-1 items-center justify-between gap-4">
        <TimerRing ms={ms} total={q.timeLimit} size={120} />
        <div className="text-center text-white">
          <div className="text-6xl font-extrabold">{answered.answered}</div>
          <div className="text-lg font-semibold text-white/80">javob / {answered.players}</div>
        </div>
        <Button variant="white" onClick={() => act('host:next')}><SkipForward className="h-4 w-4" /> Oʻtkazish</Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {q.options.map((o, i) => (
          <div key={i} className={clsx(ANSWER_STYLES[i].bg, 'flex min-h-[80px] animate-rise items-center gap-4 rounded-2xl p-5 text-xl font-bold text-white shadow-lg sm:text-2xl')} style={{ animationDelay: `${i * 80}ms` }}>
            <Shape index={i} className="h-8 w-8 shrink-0" /> {o}
          </div>
        ))}
      </div>
    </div>
  );
}

function RevealView({ r, act, socket, auto }) {
  const max = Math.max(1, ...r.distribution);
  return (
    <div className="flex flex-1 flex-col gap-4 p-4 sm:p-8">
      <div className="rounded-3xl bg-white p-5 text-center text-xl font-extrabold text-slate-900 shadow-2xl sm:text-3xl">{r.text}</div>
      <div className="flex flex-1 items-end justify-center gap-4 py-4 sm:gap-8">
        {r.distribution.map((n, i) => (
          <div key={i} className="flex w-16 flex-col items-center gap-2 sm:w-24">
            <div className="flex items-center gap-1 text-2xl font-extrabold text-white">{i === r.correctIndex && <Check className="h-6 w-6 text-green-300" />}{n}</div>
            <div className={clsx(ANSWER_STYLES[i].bg, 'w-full origin-bottom animate-grow rounded-t-xl', i !== r.correctIndex ? 'opacity-40' : 'shadow-[0_0_0_3px_white] shadow-white')} style={{ height: `${20 + (n / max) * 200}px` }} />
            <div className={clsx(ANSWER_STYLES[i].bg, 'flex w-full justify-center rounded-b-xl py-2', i !== r.correctIndex && 'opacity-40')}><Shape index={i} className="h-6 w-6" /></div>
          </div>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {r.options.map((o, i) => (
          <div key={i} className={clsx(ANSWER_STYLES[i].bg, 'flex items-center gap-3 rounded-2xl p-4 text-lg font-bold text-white', i !== r.correctIndex ? 'opacity-40' : 'ring-4 ring-white')}>
            <Shape index={i} className="h-6 w-6" /> <span className="flex-1">{o}</span> {i === r.correctIndex && <Check className="h-7 w-7" />}
          </div>
        ))}
      </div>
      {r.explanation && <div className="rounded-2xl bg-white/15 p-4 text-white backdrop-blur"><b>Izoh:</b> {r.explanation}</div>}
      <div className="flex items-center justify-end">
        {auto && <AutoNext socket={socket} at={r.autoNextAt} label={r.isLast ? 'Yakun' : 'Reyting'} className="mr-3" />}
        <Button variant="yellow" size="lg" onClick={() => act('host:next')}>{r.isLast ? 'Yakuniy natijalar' : 'Reyting'} <SkipForward className="h-5 w-5" /></Button>
      </div>
    </div>
  );
}

export default function HostPage() {
  const { sessionId } = useParams();
  const { ready } = useRequireRole(['teacher', 'admin']);
  const router = useRouter();
  const toast = useToast();
  const socketRef = useRef(null);
  const [game, setGame] = useState(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(null);
  const [question, setQuestion] = useState(null);
  const [answered, setAnswered] = useState({ answered: 0, players: 0 });
  const [reveal, setReveal] = useState(null);
  const [board, setBoard] = useState(null);
  const [final, setFinal] = useState(null);
  const [race, setRace] = useState(null);
  const [standings, setStandings] = useState(null);

  const act = useCallback(async (event, payload) => {
    const r = await emitAck(socketRef.current, event, payload);
    if (r?.error) toast(r.error, 'error');
    return r;
  }, [toast]);

  useEffect(() => {
    if (!ready) return;
    const socket = createSocket();
    socketRef.current = socket;
    const phase = (p) => setGame((g) => (g ? { ...g, phase: p } : g));

    socket.on('connect', async () => {
      const r = await emitAck(socket, 'host:join', { sessionId });
      if (r.error) { setError(r.error); return; }
      const s = r.state;
      setGame(s);
      setRace(s.race);
      setStandings(s.standings);
      if (s.question) { setQuestion(s.question); setAnswered({ answered: s.question.answered, players: s.question.players }); }
      if (s.reveal) setReveal(s.reveal);
      if (s.leaderboard) setBoard({ top: s.leaderboard });
    });
    let playerCount = 0;
    socket.on('lobby:update', ({ players, locked }) => {
      if (players.length > playerCount) play('join');
      playerCount = players.length;
      setGame((g) => (g ? { ...g, players, locked } : g));
    });
    socket.on('game:starting', (d) => { setStarting(d.startsAt); phase('starting'); play('start'); });
    socket.on('game:question', (q) => { setQuestion(q); setAnswered({ answered: q.answered, players: q.players }); setReveal(null); phase('question'); play('question'); });
    socket.on('game:answerCount', setAnswered);
    socket.on('game:reveal', (r) => { setReveal(r); phase('reveal'); play('reveal'); });
    socket.on('game:leaderboard', (b) => { setBoard(b); phase('leaderboard'); });
    socket.on('game:finished', (f) => { setFinal(f); phase('finished'); play('victory'); });
    socket.on('game:aborted', () => phase('aborted'));
    socket.on('game:race', setRace);
    socket.on('self:started', () => phase('running'));
    socket.on('self:standings', setStandings);
    socket.on('game:auto', (a) => setGame((g) => (g ? { ...g, auto: a.auto } : g)));
    return () => socket.close();
  }, [ready, sessionId]);

  if (error) {
    return (
      <div className="game-bg flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center text-white">
        <div className="text-2xl font-bold">{error}</div>
        <Link href="/sessions"><Button variant="yellow">Oʻyinlar roʻyxatiga</Button></Link>
      </div>
    );
  }
  if (!ready || !game) return <div className="game-bg min-h-screen"><PageLoader /></div>;

  async function endGame() {
    if (!confirm(game.phase === 'lobby' ? 'Oʻyin bekor qilinsinmi?' : 'Oʻyinni hozir yakunlaysizmi? Natijalar saqlanadi.')) return;
    await act('host:end');
  }

  return (
    <div className="game-bg flex min-h-screen flex-col">
      <Confetti active={game.phase === 'finished'} />
      <header className="flex items-center gap-3 px-4 py-3 sm:px-8">
        <Logo light subtitle={false} />
        <div className="flex-1" />
        {question && ['question', 'reveal', 'leaderboard'].includes(game.phase) && (
          <span className="rounded-full bg-white/15 px-3 py-1.5 text-sm font-bold text-white">{question.index + 1} / {game.totalQuestions}</span>
        )}
        <span className="hidden rounded-full bg-white/15 px-3 py-1.5 font-mono text-sm font-bold text-white sm:inline">PIN {game.pin}</span>
        {game.pace !== 'self' && !['finished', 'aborted'].includes(game.phase) && (
          <button onClick={() => act('host:auto', { on: !game.auto })} className={clsx('rounded-full px-3 py-1.5 text-sm font-bold', game.auto ? 'bg-[#C8F53A] text-slate-900' : 'bg-white/15 text-white')} title="Vaqt tugasa yoki hamma javob bersa – o‘zi keyingi savolga o‘tadi">
            Avto: {game.auto ? 'yoqilgan' : 'o‘chiq'}
          </button>
        )}
        <MuteButton />
        <button onClick={() => document.documentElement.requestFullscreen?.()} className="rounded-full bg-white/15 p-2.5 text-white hover:bg-white/25" aria-label="Toʻliq ekran"><Maximize className="h-5 w-5" /></button>
        {!['finished', 'aborted'].includes(game.phase) && <Button variant="glass" size="sm" onClick={endGame}>Yakunlash</Button>}
      </header>

      {['question', 'reveal', 'leaderboard', 'finished', 'running'].includes(game.phase) && race && (
        <div className="px-4 sm:px-8"><RacePanel race={race} /></div>
      )}
      {game.phase === 'running' && (
        <div className="flex flex-1 flex-col items-center gap-4 p-4 sm:p-8">
          <LiveStandings s={standings} host />
        </div>
      )}
      {game.phase === 'lobby' && <Lobby game={game} socket={socketRef.current} act={act} />}
      {game.phase === 'starting' && <StartCountdown socket={socketRef.current} startsAt={starting} title={game.title} />}
      {game.phase === 'question' && question && <QuestionView q={question} socket={socketRef.current} answered={answered} act={act} />}
      {game.phase === 'reveal' && reveal && <RevealView r={reveal} act={act} socket={socketRef.current} auto={game.auto} />}
      {game.phase === 'leaderboard' && board && (
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 p-4 sm:p-8">
          <h2 className="text-center text-4xl font-extrabold text-white">Reyting</h2>
          <Leaderboard rows={board.top} />
          <div className="flex items-center justify-end gap-3">{game.auto && <AutoNext socket={socketRef.current} at={board.autoNextAt} />}<Button variant="yellow" size="lg" onClick={() => act('host:next')}>Keyingi savol <SkipForward className="h-5 w-5" /></Button></div>
        </div>
      )}
      {game.phase === 'finished' && (
        <div className="flex flex-1 flex-col items-center gap-8 p-4 sm:p-8">
          <h2 className="text-4xl font-extrabold text-white">🏆 Gʻoliblar</h2>
          {final ? <Podium podium={final.podium} /> : <div className="text-white">Natijalar…</div>}
          {final && final.leaderboard.length > 3 && <div className="w-full max-w-2xl"><Leaderboard rows={final.leaderboard.slice(3)} compact /></div>}
          <div className="flex flex-wrap justify-center gap-3">
            <Link href={`/results/${game.sessionId}`}><Button variant="yellow" size="lg"><BarChart3 className="h-5 w-5" /> Batafsil tahlil</Button></Link>
            <Button variant="glass" size="lg" onClick={() => router.push('/dashboard')}>Bosh sahifa</Button>
          </div>
        </div>
      )}
      {game.phase === 'aborted' && (
        <div className="flex flex-1 flex-col items-center justify-center gap-4 text-white">
          <div className="text-3xl font-bold">Oʻyin bekor qilindi</div>
          <Link href="/quizzes"><Button variant="yellow">Quizlarga qaytish</Button></Link>
        </div>
      )}
    </div>
  );
}
