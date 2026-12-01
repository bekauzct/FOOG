// End-to-end test: REST API + full multiplayer game over real Socket.IO connections.
// Requires a reachable PostgreSQL (DATABASE_URL). Uses AI_MOCK so no OpenAI key is needed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as ioc } from 'socket.io-client';

process.env.AI_MOCK = 'true';
process.env.OPENAI_API_KEY = '';
process.env.AUTH_RATE_LIMIT = '1000';
process.env.ADMIN_EMAIL = 'admin@test.local';
process.env.ADMIN_PASSWORD = 'adminpass123';

const { start } = await import('../src/index.js');
const { pool } = await import('../src/db.js');

let server, io, base;
const sockets = [];

before(async () => {
  ({ server, io } = await start(0));
  base = `http://localhost:${server.address().port}`;
});

after(async () => {
  sockets.forEach((s) => s.close());
  io.close();
  await new Promise((r) => server.close(r));
  await pool.end();
});

async function api(method, path, { token, body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: form || (body && JSON.stringify(body)) });
  const type = res.headers.get('content-type') || '';
  const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
  return { status: res.status, data, type };
}

function connect(token) {
  const s = ioc(base, { transports: ['websocket'], auth: token ? { token } : {}, forceNew: true });
  sockets.push(s);
  return new Promise((resolve) => s.on('connect', () => resolve(s)));
}

const emit = (s, ev, payload) => new Promise((resolve) => s.emit(ev, payload, resolve));
const once = (s, ev, ms = 10_000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${ev}`)), ms);
    s.once(ev, (d) => { clearTimeout(t); resolve(d); });
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const uniq = Date.now();
let teacher, quiz;

test('auth: register, validate, login, me', async () => {
  const bad = await api('POST', '/api/auth/register', { body: { name: 'A', email: 'nope', password: '1' } });
  assert.equal(bad.status, 400);
  assert.ok(bad.data.details.length >= 2);

  const reg = await api('POST', '/api/auth/register', {
    body: { name: 'Abdulloh Ashurov', email: `teacher${uniq}@test.local`, password: 'secret123' },
  });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.user.role, 'teacher');

  const dup = await api('POST', '/api/auth/register', {
    body: { name: 'Dup', email: `teacher${uniq}@test.local`, password: 'secret123' },
  });
  assert.equal(dup.status, 409);

  const wrong = await api('POST', '/api/auth/login', { body: { email: `teacher${uniq}@test.local`, password: 'wrongpass' } });
  assert.equal(wrong.status, 401);

  const login = await api('POST', '/api/auth/login', { body: { email: `teacher${uniq}@test.local`, password: 'secret123' } });
  assert.equal(login.status, 200);
  teacher = login.data;

  const me = await api('GET', '/api/auth/me', { token: teacher.token });
  assert.equal(me.data.user.email, `teacher${uniq}@test.local`);
  assert.equal((await api('GET', '/api/quizzes')).status, 401);
});

test('players cannot create quizzes', async () => {
  const reg = await api('POST', '/api/auth/register', {
    body: { name: 'Student', email: `student${uniq}@test.local`, password: 'secret123', role: 'player' },
  });
  const r = await api('POST', '/api/quizzes', { token: reg.data.token, body: { title: 'x' } });
  assert.equal(r.status, 403);
});

test('AI generator: topic and document upload create an editable quiz', async () => {
  const r = await api('POST', '/api/ai/generate', {
    token: teacher.token,
    body: { topic: 'Oʻzbekiston tarixi', language: 'uz', count: 4, difficulty: 'easy', timeLimit: 10 },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.quiz.questions.length, 4);
  assert.equal(r.data.quiz.source, 'ai_topic');
  for (const q of r.data.quiz.questions) {
    assert.equal(q.options.length, 4);
    assert.ok(q.correctIndex >= 0 && q.correctIndex <= 3);
    assert.equal(q.timeLimit, 10);
  }
  quiz = r.data.quiz;

  const form = new FormData();
  form.append('language', 'en');
  form.append('count', '3');
  form.append('file', new Blob(['Photosynthesis converts light energy into chemical energy in chloroplasts. '.repeat(5)], { type: 'text/plain' }), 'notes.txt');
  const doc = await api('POST', '/api/ai/generate', { token: teacher.token, form });
  assert.equal(doc.status, 201, JSON.stringify(doc.data));
  assert.equal(doc.data.quiz.source, 'ai_document');

  const badFile = new FormData();
  badFile.append('file', new Blob(['MZ...'], { type: 'application/octet-stream' }), 'virus.exe');
  assert.equal((await api('POST', '/api/ai/generate', { token: teacher.token, form: badFile })).status, 400);

  const empty = await api('POST', '/api/ai/generate', { token: teacher.token, body: { topic: '' } });
  assert.equal(empty.status, 400);
});

test('quiz editor: update, validate, duplicate, delete', async () => {
  const questions = quiz.questions.map((q) => ({ ...q }));
  questions[0] = { ...questions[0], text: 'Edited question', points: 2000 };
  questions.push({ text: 'New Q', options: ['a', 'b', 'c', 'd'], correctIndex: 2, explanation: 'c', timeLimit: 10, points: 1000 });
  const up = await api('PUT', `/api/quizzes/${quiz.id}`, { token: teacher.token, body: { ...quiz, questions } });
  assert.equal(up.status, 200);
  assert.equal(up.data.quiz.questions.length, 5);
  assert.equal(up.data.quiz.questions[0].text, 'Edited question');
  quiz = up.data.quiz;

  const invalid = await api('PUT', `/api/quizzes/${quiz.id}`, {
    token: teacher.token,
    body: { ...quiz, questions: [{ text: 'x', options: ['a', 'b'], correctIndex: 5 }] },
  });
  assert.equal(invalid.status, 400);

  const dup = await api('POST', `/api/quizzes/${quiz.id}/duplicate`, { token: teacher.token });
  assert.equal(dup.status, 201);
  assert.equal((await api('DELETE', `/api/quizzes/${dup.data.quiz.id}`, { token: teacher.token })).status, 204);
  assert.equal((await api('GET', `/api/quizzes/${dup.data.quiz.id}`, { token: teacher.token })).status, 404);

  const list = await api('GET', '/api/quizzes', { token: teacher.token });
  assert.ok(list.data.quizzes.some((q) => q.id === quiz.id && q.questionCount === 5));
});

test('multiplayer game: sync, scoring, leaderboard, analytics, export', async () => {
  // Use 3 questions for speed.
  const short = { ...quiz, questions: quiz.questions.slice(0, 3) };
  await api('PUT', `/api/quizzes/${quiz.id}`, { token: teacher.token, body: short });
  const Q = short.questions;

  const sess = await api('POST', '/api/sessions', { token: teacher.token, body: { quizId: quiz.id, mode: 'classic', pace: 'live', auto: false } });
  assert.equal(sess.status, 201);
  const { sessionId, pin } = sess.data;
  assert.match(pin, /^\d{6}$/);

  const pinInfo = await api('GET', `/api/sessions/pin/${pin}`);
  assert.equal(pinInfo.data.title, quiz.title);
  assert.equal((await api('GET', '/api/sessions/pin/000000')).status, 404);

  // Host: anonymous socket must be rejected.
  const anon = await connect();
  assert.ok((await emit(anon, 'host:join', { sessionId })).error);

  const host = await connect(teacher.token);
  const hj = await emit(host, 'host:join', { sessionId });
  assert.ok(hj.ok);
  assert.equal(hj.state.phase, 'lobby');
  assert.ok((await emit(host, 'host:start')).error, 'cannot start with zero players');

  // Players join (no registration)
  const names = ['Ali', 'Vali', 'Gulnora', 'Sardor'];
  const players = [];
  for (const n of names) {
    const s = await connect();
    const lobbyUpdate = once(host, 'lobby:update');
    const r = await emit(s, 'player:join', { pin, nickname: n });
    assert.ok(r.ok, r.error);
    await lobbyUpdate;
    players.push({ s, name: n, id: r.state.playerId, token: r.token });
  }
  const dupNick = await connect();
  assert.ok((await emit(dupNick, 'player:join', { pin, nickname: 'ali' })).error, 'nick is case-insensitive unique');
  assert.ok((await emit(dupNick, 'player:join', { pin, nickname: '<script>' })).error, 'nickname validation');
  assert.ok((await emit(dupNick, 'player:join', { pin: '12', nickname: 'Bob' })).error, 'pin validation');

  // Kick the 4th player
  const kicked = players.pop();
  const kickedEv = once(kicked.s, 'game:kicked');
  assert.ok((await emit(host, 'host:kick', { playerId: kicked.id })).ok);
  await kickedEv;
  assert.ok((await emit(kicked.s, 'player:rejoin', { pin, playerId: kicked.id, token: kicked.token })).error);

  // Lock lobby
  await emit(host, 'host:lock', { locked: true });
  const late = await connect();
  assert.ok((await emit(late, 'player:join', { pin, nickname: 'Late' })).error);
  await emit(host, 'host:lock', { locked: false });

  // Players can't control the game
  assert.ok((await emit(players[0].s, 'host:start')).error);

  // Start
  const starting = Promise.all(players.map((p) => once(p.s, 'game:starting')));
  const q0 = Promise.all([once(host, 'game:question'), ...players.map((p) => once(p.s, 'game:question'))]);
  assert.ok((await emit(host, 'host:start')).ok);
  await starting;
  const [hq0, ...pq0] = await q0;
  assert.equal(hq0.index, 0);
  assert.equal(hq0.text, 'Edited question');
  for (const pq of pq0) {
    assert.equal(pq.endsAt, hq0.endsAt, 'all clients share the same deadline');
    assert.equal(pq.correctIndex, undefined, 'correct answer is never sent before reveal');
  }

  // Q1: Ali fast+correct, Vali slower+correct, Gulnora wrong.
  const c0 = Q[0].correctIndex;
  const wrong0 = (c0 + 1) % 4;
  const reveal0 = once(host, 'game:reveal');
  const results0 = players.map((p) => once(p.s, 'game:result'));
  assert.ok((await emit(players[0].s, 'player:answer', { index: c0 })).ok);
  assert.ok((await emit(players[0].s, 'player:answer', { index: c0 })).error, 'double answer rejected');
  await sleep(1500);
  assert.ok((await emit(players[1].s, 'player:answer', { index: c0 })).ok);
  assert.ok((await emit(players[2].s, 'player:answer', { index: wrong0 })).ok);
  const rv0 = await reveal0; // auto-advances when everyone has answered
  assert.equal(rv0.correctIndex, c0);
  assert.equal(rv0.distribution[c0], 2);
  assert.equal(rv0.distribution[wrong0], 1);
  const [r0a, r0b, r0c] = await Promise.all(results0);
  assert.ok(r0a.correct && r0b.correct && !r0c.correct);
  assert.ok(r0a.points > r0b.points, 'faster correct answer earns more');
  assert.ok(r0a.points <= 2000 && r0a.points >= 1000, 'question worth 2000 → 50–100%');
  assert.equal(r0c.points, 0);
  assert.equal(r0a.rank, 1);
  assert.ok((await emit(players[2].s, 'player:answer', { index: c0 })).error, 'no answers after reveal');

  // Leaderboard
  const lb = Promise.all([once(host, 'game:leaderboard'), once(players[0].s, 'game:leaderboard')]);
  await emit(host, 'host:next');
  const [hlb, plb] = await lb;
  assert.equal(hlb.top[0].nickname, 'Ali');
  assert.equal(plb.me.rank, 1);

  // Q2: reconnect Vali mid-game (new socket with token), streak bonus for Ali.
  const q1 = once(host, 'game:question');
  await emit(host, 'host:next');
  const hq1 = await q1;
  players[1].s.close();
  await sleep(200);
  const vali2 = await connect();
  const rj = await emit(vali2, 'player:rejoin', { pin, playerId: players[1].id, token: players[1].token });
  assert.ok(rj.ok, rj.error);
  assert.equal(rj.state.phase, 'question');
  assert.equal(rj.state.question.index, 1);
  assert.equal(rj.state.score, r0b.score);
  players[1].s = vali2;
  assert.ok((await emit(vali2, 'player:rejoin', { pin, playerId: players[1].id, token: 'x'.repeat(48) })).error, 'bad token rejected');

  const c1 = Q[1].correctIndex;
  const res1 = players.map((p) => once(p.s, 'game:result'));
  await emit(players[0].s, 'player:answer', { index: c1 });
  await emit(players[1].s, 'player:answer', { index: c1 });
  await emit(players[2].s, 'player:answer', { index: c1 });
  const [r1a] = await Promise.all(res1);
  assert.equal(r1a.streak, 2);
  assert.ok(r1a.points >= 500 + 100, 'streak bonus applied');
  assert.equal(hq1.index, 1);

  // Q3: nobody answers → server timer ends the question (10s limit).
  await emit(host, 'host:next'); // leaderboard
  const q2 = once(host, 'game:question');
  await emit(host, 'host:next');
  const hq2 = await q2;
  // Host may skip early via next → reveal. Let one player answer then let host skip.
  await emit(players[2].s, 'player:answer', { index: Q[2].correctIndex });
  const rv2 = once(host, 'game:reveal');
  await emit(host, 'host:next');
  const rv2d = await rv2;
  assert.equal(rv2d.isLast, true);
  assert.equal(rv2d.answered, 1);
  assert.equal(hq2.index, 2);

  // Finish
  const fin = Promise.all([once(host, 'game:finished'), ...players.map((p) => once(p.s, 'game:finished'))]);
  await emit(host, 'host:next');
  const [hf, pf0] = await fin;
  assert.equal(hf.podium[0].nickname, 'Ali');
  assert.equal(hf.totalPlayers, 3);
  assert.equal(pf0.me.rank, 1);
  await sleep(300);

  // Analytics
  const rep = await api('GET', `/api/sessions/${sessionId}/report`, { token: teacher.token });
  assert.equal(rep.status, 200);
  const R = rep.data.report;
  assert.equal(R.session.status, 'finished');
  assert.equal(R.summary.players, 3);
  assert.equal(R.players[0].nickname, 'Ali');
  assert.equal(R.players[0].correct, 2);
  assert.equal(R.players[0].unanswered, 1);
  assert.equal(R.questions[0].correct, 2);
  assert.equal(R.questions[0].wrong, 1);
  assert.equal(R.questions[2].unanswered, 2);
  assert.equal(R.players[0].score, hf.podium[0].score, 'DB score matches live score');

  // Other teachers can't see it
  const other = await api('POST', '/api/auth/register', {
    body: { name: 'Other', email: `other${uniq}@test.local`, password: 'secret123' },
  });
  assert.equal((await api('GET', `/api/sessions/${sessionId}/report`, { token: other.data.token })).status, 403);

  // Exports
  const x = await api('GET', `/api/sessions/${sessionId}/export.xlsx`, { token: teacher.token });
  assert.equal(x.status, 200);
  assert.equal(x.data.subarray(0, 2).toString(), 'PK');
  const pdf = await api('GET', `/api/sessions/${sessionId}/export.pdf`, { token: teacher.token });
  assert.equal(pdf.status, 200);
  assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-');

  // Dashboard stats
  const st = await api('GET', '/api/stats/dashboard?days=7', { token: teacher.token });
  assert.equal(st.status, 200);
  assert.equal(st.data.totals.games, 1);
  assert.equal(st.data.totals.participants, 3);
  assert.equal(st.data.activity.length, 7);
  assert.equal(st.data.activity.at(-1).participants, 3);
});

test('timer: question ends automatically when time runs out', async () => {
  const q = await api('POST', '/api/quizzes', {
    token: teacher.token,
    body: { title: 'Timer', questions: [{ text: 'T?', options: ['1', '2', '3', '4'], correctIndex: 0, timeLimit: 5 }] },
  });
  const sess = await api('POST', '/api/sessions', { token: teacher.token, body: { quizId: q.data.quiz.id, mode: 'blitz', pace: 'live', auto: false } });
  const host = await connect(teacher.token);
  await emit(host, 'host:join', { sessionId: sess.data.sessionId });
  const p = await connect();
  await emit(p, 'player:join', { pin: sess.data.pin, nickname: 'Slow' });
  const qe = once(host, 'game:question');
  await emit(host, 'host:start');
  const hq = await qe;
  assert.equal(hq.timeLimit, 5, 'blitz halves time but min is 5s');
  const t0 = Date.now();
  const result = await once(p, 'game:result', 10_000);
  const elapsed = Date.now() - t0;
  assert.equal(result.answered, false);
  assert.ok(elapsed >= 4500 && elapsed < 7000, `ended after ${elapsed}ms`);
  await emit(host, 'host:end');
});

test('self-paced: each player advances on answer, finished players see live standings', async () => {
  const qs = [0, 1, 2].map((i) => ({ text: `S${i}?`, options: ['a', 'b', 'c', 'd'], correctIndex: 0, timeLimit: 20 }));
  const q = await api('POST', '/api/quizzes', { token: teacher.token, body: { title: 'Self', questions: qs } });
  const sess = await api('POST', '/api/sessions', { token: teacher.token, body: { quizId: q.data.quiz.id } });
  const host = await connect(teacher.token);
  await emit(host, 'host:join', { sessionId: sess.data.sessionId });
  const fast = await connect(), slow = await connect();
  await emit(fast, 'player:join', { pin: sess.data.pin, nickname: 'Fast' });
  await emit(slow, 'player:join', { pin: sess.data.pin, nickname: 'Slow' });
  const f0 = once(fast, 'game:question', 8000), s0 = once(slow, 'game:question', 8000);
  await emit(host, 'host:start');
  assert.equal((await f0).index, 0); assert.equal((await s0).index, 0);
  // Fast hammasini darhol yechadi, Slow faqat birinchisini
  for (let i = 0; i < 3; i++) {
    const nextQ = i < 2 ? once(fast, 'game:question') : once(fast, 'self:finished');
    assert.deepEqual(await emit(fast, 'player:answer', { index: 0 }), { ok: true });
    const n = await nextQ;
    if (i < 2) { assert.equal(n.index, i + 1, 'next question comes right after answering'); assert.equal(n.last.correct, true); }
    else { assert.equal(n.me.place, 1); assert.equal(n.finishedCount, 1); }
  }
  const s1 = once(slow, 'game:question');
  await emit(slow, 'player:answer', { index: 1 });
  assert.equal((await s1).index, 1, 'slow player is on its own question');
  assert.ok((await emit(host, 'host:next')).error, 'host cannot push players in self-paced mode');
  // Slow tugatganda Fast jonli natijani oladi, hamma tugatgach o'yin yakunlanadi
  const upd = once(fast, 'self:standings', 5000);
  const fin = once(host, 'game:finished', 8000);
  const s2 = once(slow, 'game:question');
  await emit(slow, 'player:answer', { index: 0 });
  assert.equal((await s2).index, 2);
  await emit(slow, 'player:answer', { index: 0 });
  const st = await upd;
  assert.equal(st.finishedCount, 2);
  assert.deepEqual(st.finished.map((r) => r.nickname), ['Fast', 'Slow']);
  const final = await fin;
  assert.equal(final.podium[0].nickname, 'Fast');
});

test('admin panel endpoints are admin-only', async () => {
  assert.equal((await api('GET', '/api/admin/stats', { token: teacher.token })).status, 403);
  const login = await api('POST', '/api/auth/login', { body: { email: 'admin@test.local', password: 'adminpass123' } });
  assert.equal(login.data.user.role, 'admin');
  const st = await api('GET', '/api/admin/stats', { token: login.data.token });
  assert.equal(st.status, 200);
  assert.ok(st.data.stats.users >= 3);
  const users = await api('GET', '/api/admin/users', { token: login.data.token });
  const t = users.data.users.find((u) => u.email === `teacher${uniq}@test.local`);
  const dis = await api('PATCH', `/api/admin/users/${t.id}`, { token: login.data.token, body: { isActive: false } });
  assert.equal(dis.data.user.is_active, false);
  assert.equal((await api('GET', '/api/auth/me', { token: teacher.token })).status, 401, 'disabled user loses access');
  await api('PATCH', `/api/admin/users/${t.id}`, { token: login.data.token, body: { isActive: true } });
});
