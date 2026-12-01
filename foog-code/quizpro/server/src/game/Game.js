import crypto from 'node:crypto';
import { query } from '../db.js';
import { calculatePoints, effectiveTimeLimit } from '../services/scoring.js';

export const PHASE = {
  LOBBY: 'lobby',
  STARTING: 'starting',
  QUESTION: 'question',
  REVEAL: 'reveal',
  LEADERBOARD: 'leaderboard',
  RUNNING: 'running', // o'z tezligida: har bir o'yinchi savollarni o'zi ketma-ket yechadi
  FINISHED: 'finished',
  ABORTED: 'aborted',
};

const START_COUNTDOWN_MS = 3000;
const LATE_GRACE_MS = 600; // network latency allowance after the visible deadline
const HOST_GONE_TIMEOUT_MS = 10 * 60 * 1000;
// Avto-o'tish: javob ko'rsatilgandan keyin va reytingdan keyin shuncha kutib, o'zi keyingi bosqichga o'tadi
export const AUTO_REVEAL_MS = 5000;
export const AUTO_LEADERBOARD_MS = 4000;
const RACE_LANES = 8;
const SELF_BROADCAST_MS = 300; // o'z tezligida: poyga/natijalarni yuborishni zichlashtirish (ko'p o'yinchida tarmoqni to'ldirmaslik)
const SELF_DEADLINE_BUFFER_MS = 60 * 1000; // hamma savollar vaqti + shu – keyin o'yin o'zi yakunlanadi // poyga panelida ko'rsatiladigan yuguruvchilar (o'yinchida + o'zi)

const logDbError = (what) => (err) => console.error(`[game] failed to ${what}:`, err.message);

/**
 * One live game. All timing is authoritative on the server: clients get absolute
 * `endsAt` timestamps plus `serverNow` so they can correct for clock skew.
 */
export class Game {
  constructor({ io, sessionId, pin, hostId, title, questions, mode, maxPlayers, onDispose, auto = true, pace = 'self' }) {
    this.io = io;
    this.sessionId = sessionId;
    this.pin = pin;
    this.hostId = hostId;
    this.title = title;
    this.questions = questions;
    this.mode = mode;
    this.maxPlayers = maxPlayers;
    this.onDispose = onDispose;

    this.phase = PHASE.LOBBY;
    this.locked = false;
    this.players = new Map(); // id -> player
    this.currentIndex = -1;
    this.questionStartedAt = 0;
    this.questionEndsAt = 0;
    this.currentAnswers = new Map(); // playerId -> answer
    this.timer = null;
    this.hostSockets = new Set();
    this.hostGoneTimer = null;
    this.lastReveal = null;
    this.auto = Boolean(auto);
    this.pace = pace === 'live' ? 'live' : 'self';
    this.selfTimer = null;
    this.selfDeadline = 0;
    this.autoTimer = null;
    this.autoNextAt = null;
  }

  get playerRoom() { return `game:${this.pin}`; }
  get hostRoom() { return `host:${this.pin}`; }
  get activePlayers() { return [...this.players.values()].filter((p) => !p.kicked); }
  get connectedPlayers() { return this.activePlayers.filter((p) => p.socketIds.size > 0); }
  get question() { return this.questions[this.currentIndex]; }
  get isOver() { return this.phase === PHASE.FINISHED || this.phase === PHASE.ABORTED; }
  get selfPaced() { return this.pace === 'self'; }

  timeLimitFor(q) { return effectiveTimeLimit(this.mode, q.timeLimit); }

  // ───────────────────────── helpers ─────────────────────────

  emitHost(event, payload) { this.io.to(this.hostRoom).emit(event, payload); }
  emitPlayers(event, payload) { this.io.to(this.playerRoom).emit(event, payload); }
  emitToPlayer(p, event, payload) { for (const sid of p.socketIds) this.io.to(sid).emit(event, payload); }

  publicPlayers() {
    return this.activePlayers.map((p) => ({
      id: p.id, nickname: p.nickname, score: p.score, connected: p.socketIds.size > 0,
    }));
  }

  ranking() {
    // O'z tezligida: ochko, teng bo'lsa – oldinroq tugatgan yuqorida
    const fin = (p) => p.finishedAt || Infinity;
    return this.activePlayers
      .slice()
      .sort((a, b) => b.score - a.score || (this.selfPaced ? fin(a) - fin(b) : 0) || a.joinedAt - b.joinedAt)
      .map((p, i) => ({
        rank: i + 1, id: p.id, nickname: p.nickname, score: p.score, correct: p.correct, streak: p.streak,
        ...(this.selfPaced ? { answered: p.qIndex ?? 0, finished: Boolean(p.finishedAt), timeMs: p.finishedAt && this.startedAt ? p.finishedAt - this.startedAt : null } : {}),
      }));
  }

  rankOf(playerId) {
    return this.ranking().find((r) => r.id === playerId)?.rank ?? null;
  }

  /**
   * Poyga paneli: har bir o'yinchi darvoza tomon yuguradi. Peshqadam o'tgan savollar ulushicha oldinga siljiydi
   * (oxirgi savolda darvozaga yetadi), qolganlar ochkosiga qarab undan ortda.
   * forPlayerId berilsa – yuqoridagilar + shu o'yinchining o'zi (ro'yxatdan tashqarida bo'lsa ham).
   */
  racePayload(forPlayerId) {
    const ranking = this.ranking();
    const done = this.phase === PHASE.QUESTION || this.phase === PHASE.STARTING ? Math.max(this.currentIndex, 0)
      : this.phase === PHASE.LOBBY ? 0 : this.currentIndex + 1;
    const leaderProgress = this.questions.length ? Math.min(1, done / this.questions.length) : 0;
    const top = ranking[0]?.score || 0;
    const total = this.questions.length || 1;
    // O'z tezligida yuguruvchi yechgan savollar ulushicha siljiydi (tugatgan – darvozada)
    const row = (r) => ({ id: r.id, nickname: r.nickname, score: r.score, rank: r.rank, finished: r.finished,
      progress: this.selfPaced ? +Math.min(1, (r.answered ?? 0) / total).toFixed(4) : top > 0 ? +(leaderProgress * (r.score / top)).toFixed(4) : 0 });
    const lanes = ranking.slice(0, forPlayerId ? 4 : RACE_LANES).map(row);
    if (forPlayerId && !lanes.some((l) => l.id === forPlayerId)) {
      const me = ranking.find((r) => r.id === forPlayerId);
      if (me) lanes.push(row(me));
    }
    return { lanes, total: ranking.length, done, totalQuestions: this.questions.length, selfPaced: this.selfPaced, finishedCount: this.selfPaced ? ranking.filter((r) => r.finished).length : undefined };
  }

  /** O'z tezligida: tugatganlar reytingi (1-2-3 o'rinlar) va hali yechayotganlar */
  standingsPayload(forPlayerId) {
    const ranking = this.ranking();
    const finished = ranking.filter((r) => r.finished).map((r, i) => ({ ...r, place: i + 1 }));
    const running = ranking.filter((r) => !r.finished).map((r) => ({ id: r.id, nickname: r.nickname, answered: r.answered, score: r.score }));
    const me = forPlayerId ? finished.find((r) => r.id === forPlayerId) || null : null;
    return { finished: finished.slice(0, 50), running: running.slice(0, 50), finishedCount: finished.length, total: ranking.length, totalQuestions: this.questions.length, me };
  }

  scheduleSelfBroadcast() {
    if (this.selfTimer || this.isOver) return;
    this.selfTimer = setTimeout(() => {
      this.selfTimer = null;
      if (this.isOver) return;
      this.broadcastRace();
      const s = this.standingsPayload();
      this.emitHost('self:standings', s);
      for (const p of this.activePlayers) if (p.finishedAt) this.emitToPlayer(p, 'self:standings', this.standingsPayload(p.id));
    }, SELF_BROADCAST_MS);
  }

  // ───────────────────────── o'z tezligida ─────────────────────────
  selfQuestionPayload(p, last) {
    const q = this.questions[p.qIndex];
    return {
      self: true, index: p.qIndex, total: this.questions.length, text: q.text, options: q.options,
      timeLimit: this.timeLimitFor(q), points: q.points, startedAt: p.qStartedAt, endsAt: p.qEndsAt, serverNow: Date.now(),
      score: p.score, rank: this.rankOf(p.id),
      ...(last ? { last } : {}),
    };
  }

  selfAdvance(p, last) {
    clearTimeout(p.qTimer);
    if (this.isOver || p.kicked) return;
    if (p.qIndex >= this.questions.length) {
      if (!p.finishedAt) p.finishedAt = Date.now();
      this.emitToPlayer(p, 'self:finished', { ...this.standingsPayload(p.id), last, score: p.score });
      this.scheduleSelfBroadcast();
      // Hamma (chiqarib yuborilmaganlar) tugatsa – o'yin yakunlanadi
      if (this.activePlayers.every((x) => x.finishedAt)) setTimeout(() => this.finish(), 1500);
      return;
    }
    const q = this.questions[p.qIndex];
    p.qStartedAt = Date.now();
    p.qEndsAt = p.qStartedAt + this.timeLimitFor(q) * 1000;
    // Vaqt tugasa – javobsiz keyingi savolga
    p.qTimer = setTimeout(() => {
      if (this.isOver) return;
      p.streak = 0;
      p.qIndex++;
      this.selfAdvance(p, { timeout: true, correct: false, points: 0 });
      this.scheduleSelfBroadcast();
    }, this.timeLimitFor(q) * 1000 + LATE_GRACE_MS);
    this.emitToPlayer(p, 'game:question', this.selfQuestionPayload(p, last));
  }

  selfAnswer(p, selectedIndex) {
    const now = Date.now();
    if (p.finishedAt) return { error: 'Siz barcha savollarni tugatdingiz' };
    if (now > p.qEndsAt + LATE_GRACE_MS) return { error: 'Vaqt tugadi' };
    const idx = p.qIndex;
    const q = this.questions[idx];
    const limitSec = this.timeLimitFor(q);
    const responseMs = Math.min(now - p.qStartedAt, limitSec * 1000);
    const correct = selectedIndex === q.correctIndex;
    const streak = correct ? p.streak + 1 : 0;
    const points = calculatePoints({ mode: this.mode, correct, responseMs, timeLimitSec: limitSec, basePoints: q.points, streak });
    p.score += points;
    if (correct) p.correct++;
    p.streak = streak;
    p.qIndex++;
    query(
      `INSERT INTO answers(session_id, player_id, question_index, selected_index, is_correct, response_ms, points)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (player_id, question_index) DO NOTHING`,
      [this.sessionId, p.id, idx, selectedIndex, correct, responseMs, points],
    ).catch(logDbError('save answer'));
    this.selfAdvance(p, { correct, points, streak, correctAnswer: correct ? undefined : q.options[q.correctIndex] });
    this.scheduleSelfBroadcast();
    return { ok: true };
  }

  /** Poyga panelini hammaga yuborish (javoblar ko'rsatilgandan keyin) */
  broadcastRace() {
    this.emitHost('game:race', this.racePayload());
    for (const p of this.activePlayers) this.emitToPlayer(p, 'game:race', this.racePayload(p.id));
  }

  // ───────────────────────── avto-o'tish ─────────────────────────
  scheduleAuto(ms) {
    clearTimeout(this.autoTimer);
    this.autoNextAt = null;
    if (!this.auto || this.isOver) return null;
    this.autoNextAt = Date.now() + ms;
    this.autoTimer = setTimeout(() => { this.autoNextAt = null; this.next(); }, ms);
    return this.autoNextAt;
  }
  cancelAuto() { clearTimeout(this.autoTimer); this.autoTimer = null; this.autoNextAt = null; }

  setAuto(on) {
    this.auto = Boolean(on);
    if (!this.auto) this.cancelAuto();
    else if (this.phase === PHASE.REVEAL) this.scheduleAuto(AUTO_REVEAL_MS);
    else if (this.phase === PHASE.LEADERBOARD) this.scheduleAuto(AUTO_LEADERBOARD_MS);
    const payload = { auto: this.auto, autoNextAt: this.autoNextAt, serverNow: Date.now() };
    this.emitHost('game:auto', payload);
    this.emitPlayers('game:auto', payload);
  }

  broadcastLobby() {
    const payload = { players: this.publicPlayers(), locked: this.locked };
    this.emitHost('lobby:update', payload);
    this.emitPlayers('lobby:update', { count: payload.players.length, locked: this.locked });
  }

  questionPayload(forHost) {
    const q = this.question;
    return {
      index: this.currentIndex,
      total: this.questions.length,
      text: q.text,
      options: q.options,
      timeLimit: this.timeLimitFor(q),
      points: q.points,
      startedAt: this.questionStartedAt,
      endsAt: this.questionEndsAt,
      serverNow: Date.now(),
      ...(forHost ? { answered: this.currentAnswers.size, players: this.connectedPlayers.length } : {}),
    };
  }

  // ───────────────────────── host lifecycle ─────────────────────────

  hostConnected(socket) {
    this.hostSockets.add(socket.id);
    socket.join(this.hostRoom);
    clearTimeout(this.hostGoneTimer);
    this.hostGoneTimer = null;
    this.emitPlayers('host:status', { connected: true });
  }

  hostDisconnected(socketId) {
    this.hostSockets.delete(socketId);
    if (this.hostSockets.size || this.isOver) return;
    this.emitPlayers('host:status', { connected: false });
    this.hostGoneTimer = setTimeout(() => {
      if (this.phase === PHASE.LOBBY) this.abort('host_left');
      else this.finish();
    }, HOST_GONE_TIMEOUT_MS);
  }

  hostSnapshot() {
    return {
      sessionId: this.sessionId,
      pin: this.pin,
      title: this.title,
      mode: this.mode,
      phase: this.phase,
      locked: this.locked,
      totalQuestions: this.questions.length,
      players: this.publicPlayers(),
      question: this.phase === PHASE.QUESTION ? this.questionPayload(true) : null,
      reveal: this.phase === PHASE.REVEAL ? this.lastReveal : null,
      leaderboard: [PHASE.LEADERBOARD, PHASE.FINISHED].includes(this.phase) ? this.ranking().slice(0, 10) : null,
      currentIndex: this.currentIndex,
      auto: this.auto,
      autoNextAt: this.autoNextAt,
      serverNow: Date.now(),
      race: this.phase === PHASE.LOBBY ? null : this.racePayload(),
      pace: this.pace,
      standings: this.selfPaced && this.phase !== PHASE.LOBBY ? this.standingsPayload() : null,
    };
  }

  // ───────────────────────── players ─────────────────────────

  async addPlayer({ nickname, userId, socket }) {
    if (this.isOver) return { error: 'Bu oʻyin allaqachon tugagan' };
    if (this.locked) return { error: 'Oʻyin yopilgan, yangi ishtirokchilar qabul qilinmaydi' };
    if (this.activePlayers.length >= this.maxPlayers) return { error: 'Oʻyin toʻla' };
    const lower = nickname.toLowerCase();
    if ([...this.players.values()].some((p) => p.nickname.toLowerCase() === lower)) {
      return { error: 'Bu nik band, boshqasini tanlang' };
    }

    let id;
    try {
      const { rows } = await query(
        'INSERT INTO players(session_id, user_id, nickname) VALUES ($1, $2, $3) RETURNING id',
        [this.sessionId, userId || null, nickname],
      );
      id = rows[0].id;
    } catch (err) {
      if (err.code === '23505') return { error: 'Bu nik band, boshqasini tanlang' };
      throw err;
    }
    // Re-check after the await: the game could have ended or a race could have filled the nick.
    if (this.isOver) return { error: 'Bu oʻyin allaqachon tugagan' };

    const player = {
      id,
      nickname,
      token: crypto.randomBytes(24).toString('hex'),
      score: 0,
      correct: 0,
      streak: 0,
      kicked: false,
      joinedAt: Date.now(),
      socketIds: new Set(),
    };
    this.players.set(id, player);
    this.attachPlayerSocket(player, socket);
    // O'z tezligida o'yin boshlangandan keyin qo'shilgan o'yinchi ham darhol yecha boshlaydi
    if (this.selfPaced && this.phase === PHASE.RUNNING) { player.qIndex = 0; setTimeout(() => this.selfAdvance(player), 300); }
    return { player };
  }

  attachPlayerSocket(player, socket) {
    player.socketIds.add(socket.id);
    socket.join(this.playerRoom);
    socket.data.pin = this.pin;
    socket.data.playerId = player.id;
    this.broadcastLobby();
  }

  rejoinPlayer({ playerId, token, socket }) {
    const p = this.players.get(playerId);
    if (!p || p.kicked) return { error: 'Ishtirokchi topilmadi' };
    const digest = (v) => crypto.createHash('sha256').update(String(v)).digest();
    if (!crypto.timingSafeEqual(digest(p.token), digest(token))) {
      return { error: 'Ishtirokchi topilmadi' };
    }
    this.attachPlayerSocket(p, socket);
    return { player: p };
  }

  playerDisconnected(playerId, socketId) {
    const p = this.players.get(playerId);
    if (!p) return;
    p.socketIds.delete(socketId);
    if (!this.isOver) this.broadcastLobby();
    this.maybeEndQuestionEarly();
  }

  playerSnapshot(playerId) {
    const p = this.players.get(playerId);
    const base = {
      pin: this.pin,
      title: this.title,
      phase: this.phase,
      playerId,
      nickname: p.nickname,
      score: p.score,
      rank: this.rankOf(playerId),
      totalQuestions: this.questions.length,
      hostConnected: this.hostSockets.size > 0,
      auto: this.auto,
      autoNextAt: this.autoNextAt,
      serverNow: Date.now(),
      race: this.phase === PHASE.LOBBY ? null : this.racePayload(playerId),
      pace: this.pace,
    };
    if (this.phase === PHASE.RUNNING) {
      if (p.finishedAt) return { ...base, selfFinished: this.standingsPayload(playerId) };
      return { ...base, question: this.selfQuestionPayload(p), answered: null, progress: p.qIndex };
    }
    if (this.phase === PHASE.QUESTION) {
      const a = this.currentAnswers.get(playerId);
      return { ...base, question: this.questionPayload(false), answered: a ? a.selectedIndex : null };
    }
    if (this.phase === PHASE.REVEAL && this.lastReveal) {
      return { ...base, result: this.playerResult(p) };
    }
    if (this.phase === PHASE.FINISHED) {
      return { ...base, final: this.finalPayload() };
    }
    return base;
  }

  kick(playerId) {
    const p = this.players.get(playerId);
    if (!p || p.kicked) return false;
    p.kicked = true;
    this.emitToPlayer(p, 'game:kicked', {});
    for (const sid of p.socketIds) this.io.in(sid).socketsLeave(this.playerRoom);
    p.socketIds.clear();
    query('UPDATE players SET kicked = TRUE WHERE id = $1', [p.id]).catch(logDbError('kick player'));
    this.currentAnswers.delete(p.id);
    clearTimeout(p.qTimer);
    this.broadcastLobby();
    this.maybeEndQuestionEarly();
    if (this.selfPaced && this.phase === PHASE.RUNNING) {
      this.scheduleSelfBroadcast();
      if (this.activePlayers.length && this.activePlayers.every((x) => x.finishedAt)) setTimeout(() => this.finish(), 1500);
    }
    return true;
  }

  setLocked(locked) {
    this.locked = Boolean(locked);
    this.broadcastLobby();
  }

  // ───────────────────────── game flow ─────────────────────────

  start() {
    if (this.phase !== PHASE.LOBBY) return { error: 'Oʻyin allaqachon boshlangan' };
    if (this.activePlayers.length === 0) return { error: 'Kamida bitta ishtirokchi kerak' };
    if (this.questions.length === 0) return { error: 'Quizda savollar yoʻq' };
    this.phase = PHASE.STARTING;
    const startsAt = Date.now() + START_COUNTDOWN_MS;
    const payload = { startsAt, serverNow: Date.now(), totalQuestions: this.questions.length };
    this.emitHost('game:starting', payload);
    this.emitPlayers('game:starting', payload);
    query(`UPDATE game_sessions SET status = 'running', started_at = now() WHERE id = $1`, [this.sessionId])
      .catch(logDbError('mark session running'));
    this.timer = setTimeout(() => (this.selfPaced ? this.startSelf() : this.startQuestion(0)), START_COUNTDOWN_MS);
    return { ok: true };
  }

  startSelf() {
    this.phase = PHASE.RUNNING;
    this.startedAt = Date.now();
    const totalMs = this.questions.reduce((s, q) => s + this.timeLimitFor(q) * 1000 + LATE_GRACE_MS, 0);
    this.selfDeadline = this.startedAt + totalMs + SELF_DEADLINE_BUFFER_MS;
    this.timer = setTimeout(() => this.finish(), totalMs + SELF_DEADLINE_BUFFER_MS);
    this.emitHost('self:started', { startedAt: this.startedAt, deadline: this.selfDeadline, serverNow: Date.now() });
    for (const p of this.activePlayers) { p.qIndex = 0; this.selfAdvance(p); }
    this.broadcastRace();
  }

  startQuestion(index) {
    clearTimeout(this.timer);
    this.cancelAuto();
    this.currentIndex = index;
    this.currentAnswers = new Map();
    this.lastReveal = null;
    const limitMs = this.timeLimitFor(this.question) * 1000;
    this.questionStartedAt = Date.now();
    this.questionEndsAt = this.questionStartedAt + limitMs;
    this.phase = PHASE.QUESTION;
    this.emitHost('game:question', this.questionPayload(true));
    this.emitPlayers('game:question', this.questionPayload(false));
    this.timer = setTimeout(() => this.endQuestion(), limitMs + LATE_GRACE_MS);
  }

  submitAnswer(playerId, selectedIndex) {
    const now = Date.now();
    const p = this.players.get(playerId);
    if (!p || p.kicked) return { error: 'Ishtirokchi topilmadi' };
    if (this.selfPaced) return this.phase === PHASE.RUNNING ? this.selfAnswer(p, selectedIndex) : { error: 'Hozir javob qabul qilinmaydi' };
    if (this.phase !== PHASE.QUESTION) return { error: 'Hozir javob qabul qilinmaydi' };
    if (this.currentAnswers.has(playerId)) return { error: 'Siz allaqachon javob berdingiz' };
    if (now > this.questionEndsAt + LATE_GRACE_MS) return { error: 'Vaqt tugadi' };

    const q = this.question;
    const limitSec = this.timeLimitFor(q);
    const responseMs = Math.min(now - this.questionStartedAt, limitSec * 1000);
    const correct = selectedIndex === q.correctIndex;
    const streak = correct ? p.streak + 1 : 0;
    const points = calculatePoints({
      mode: this.mode, correct, responseMs, timeLimitSec: limitSec, basePoints: q.points, streak,
    });
    this.currentAnswers.set(playerId, { selectedIndex, correct, responseMs, points, streak });

    query(
      `INSERT INTO answers(session_id, player_id, question_index, selected_index, is_correct, response_ms, points)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (player_id, question_index) DO NOTHING`,
      [this.sessionId, playerId, this.currentIndex, selectedIndex, correct, responseMs, points],
    ).catch(logDbError('save answer'));

    this.emitHost('game:answerCount', { answered: this.currentAnswers.size, players: this.connectedPlayers.length });
    this.maybeEndQuestionEarly();
    return { ok: true };
  }

  maybeEndQuestionEarly() {
    if (this.phase !== PHASE.QUESTION) return;
    const connected = this.connectedPlayers;
    if (connected.length > 0 && connected.every((p) => this.currentAnswers.has(p.id))) {
      this.endQuestion();
    }
  }

  playerResult(p) {
    const a = this.currentAnswers.get(p.id);
    return {
      answered: Boolean(a),
      selectedIndex: a?.selectedIndex ?? null,
      correct: Boolean(a?.correct),
      points: a?.points ?? 0,
      streak: p.streak,
      score: p.score,
      rank: this.rankOf(p.id),
      correctIndex: this.question.correctIndex,
      correctAnswer: this.question.options[this.question.correctIndex],
      explanation: this.question.explanation,
      isLast: this.currentIndex === this.questions.length - 1,
    };
  }

  endQuestion() {
    if (this.phase !== PHASE.QUESTION) return;
    clearTimeout(this.timer);
    this.phase = PHASE.REVEAL;

    const q = this.question;
    const distribution = [0, 0, 0, 0];
    for (const p of this.activePlayers) {
      const a = this.currentAnswers.get(p.id);
      if (a) {
        distribution[a.selectedIndex]++;
        p.score += a.points;
        if (a.correct) p.correct++;
        p.streak = a.streak;
      } else {
        p.streak = 0;
      }
    }

    const ranking = this.ranking();
    this.lastReveal = {
      index: this.currentIndex,
      total: this.questions.length,
      text: q.text,
      options: q.options,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
      distribution,
      answered: this.currentAnswers.size,
      players: this.activePlayers.length,
      top: ranking.slice(0, 5),
      isLast: this.currentIndex === this.questions.length - 1,
    };
    // Vaqt tugadi yoki hamma javob berdi – avto rejimda bir necha soniyadan keyin o'zi davom etadi
    const autoNextAt = this.scheduleAuto(AUTO_REVEAL_MS);
    this.lastReveal.autoNextAt = autoNextAt;
    this.lastReveal.serverNow = Date.now();
    this.emitHost('game:reveal', this.lastReveal);
    for (const p of this.activePlayers) this.emitToPlayer(p, 'game:result', { ...this.playerResult(p), autoNextAt, serverNow: Date.now() });
    this.broadcastRace();

    this.persistScores();
  }

  showLeaderboard() {
    this.phase = PHASE.LEADERBOARD;
    const ranking = this.ranking();
    const autoNextAt = this.scheduleAuto(AUTO_LEADERBOARD_MS);
    const payload = {
      top: ranking.slice(0, 10),
      index: this.currentIndex,
      total: this.questions.length,
      autoNextAt,
      serverNow: Date.now(),
    };
    this.emitHost('game:leaderboard', payload);
    for (const p of this.activePlayers) {
      const me = ranking.find((r) => r.id === p.id);
      this.emitToPlayer(p, 'game:leaderboard', { ...payload, top: ranking.slice(0, 5), me });
    }
  }

  /** Host "next" button: question → reveal → leaderboard → next question … → finished. */
  next() {
    this.cancelAuto();
    switch (this.phase) {
      case PHASE.QUESTION:
        this.endQuestion();
        return { ok: true };
      case PHASE.REVEAL:
        if (this.currentIndex >= this.questions.length - 1) this.finish();
        // Avto rejimda har savoldan keyingi reyting ko'rsatilmaydi – poyga paneli kifoya
        else if (this.auto) this.startQuestion(this.currentIndex + 1);
        else this.showLeaderboard();
        return { ok: true };
      case PHASE.LEADERBOARD:
        this.startQuestion(this.currentIndex + 1);
        return { ok: true };
      case PHASE.RUNNING:
        return { error: 'O‘z tezligida rejimida har kim o‘zi o‘tadi' };
      default:
        return { error: 'Bu bosqichda keyingisiga oʻtib boʻlmaydi' };
    }
  }

  finalPayload() {
    const ranking = this.ranking();
    return { podium: ranking.slice(0, 3), leaderboard: ranking.slice(0, 10), totalPlayers: ranking.length, sessionId: this.sessionId };
  }

  finish() {
    if (this.isOver) return;
    if (this.phase === PHASE.QUESTION) this.endQuestion();
    clearTimeout(this.timer);
    clearTimeout(this.hostGoneTimer);
    this.cancelAuto();
    clearTimeout(this.selfTimer); this.selfTimer = null;
    for (const p of this.players.values()) clearTimeout(p.qTimer);
    this.phase = PHASE.FINISHED;
    const final = this.finalPayload();
    const ranking = this.ranking();
    this.broadcastRace();
    this.emitHost('game:finished', final);
    for (const p of this.activePlayers) {
      const me = ranking.find((r) => r.id === p.id);
      this.emitToPlayer(p, 'game:finished', { ...final, me });
    }
    this.persistScores(true)
      .then(() => query(`UPDATE game_sessions SET status = 'finished', ended_at = now() WHERE id = $1`, [this.sessionId]))
      .catch(logDbError('finalise session'));
    this.scheduleDispose();
  }

  abort(reason = 'host_ended') {
    if (this.isOver) return;
    clearTimeout(this.timer);
    this.cancelAuto();
    clearTimeout(this.selfTimer);
    for (const p of this.players.values()) clearTimeout(p.qTimer);
    clearTimeout(this.hostGoneTimer);
    this.phase = PHASE.ABORTED;
    this.emitPlayers('game:aborted', { reason });
    this.emitHost('game:aborted', { reason });
    query(`UPDATE game_sessions SET status = 'aborted', ended_at = now() WHERE id = $1`, [this.sessionId])
      .catch(logDbError('abort session'));
    this.scheduleDispose(5000);
  }

  /** Host ends the game: before it starts → abort; after → finish and keep results. */
  end() {
    if (this.phase === PHASE.LOBBY || this.phase === PHASE.STARTING && this.currentIndex < 0) this.abort();
    else this.finish();
  }

  async persistScores(final = false) {
    const ranking = this.ranking();
    if (!ranking.length) return;
    await query(
      `UPDATE players AS p SET score = v.score, correct_count = v.correct, final_rank = CASE WHEN $5 THEN v.rank ELSE p.final_rank END
       FROM (SELECT unnest($1::uuid[]) AS id, unnest($2::int[]) AS score, unnest($3::int[]) AS correct, unnest($4::int[]) AS rank) v
       WHERE p.id = v.id`,
      [ranking.map((r) => r.id), ranking.map((r) => r.score), ranking.map((r) => r.correct), ranking.map((r) => r.rank), final],
    ).catch(logDbError('save scores'));
  }

  scheduleDispose(ms = 10 * 60 * 1000) {
    setTimeout(() => this.onDispose?.(this), ms).unref?.();
  }

  dispose() {
    clearTimeout(this.timer);
    this.cancelAuto();
    clearTimeout(this.selfTimer);
    for (const p of this.players.values()) clearTimeout(p.qTimer);
    clearTimeout(this.hostGoneTimer);
  }
}
