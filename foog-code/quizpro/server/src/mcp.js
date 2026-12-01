// QuizPro MCP serveri (Streamable HTTP, holatsiz). Claude, ChatGPT va boshqa MCP mijozlari o'qituvchi ruxsati
// bilan (OAuth) uning quizlarini ko'radi, yaratadi, tahrirlaydi va o'yin ochadi. Savollarni mijozning o'z AI'si tuzadi.
import { Router } from 'express';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { config } from './config.js';
import { query, withTransaction } from './db.js';
import { quizSchema, POINT_VALUES } from './schemas.js';
import { insertQuiz, insertQuestions, loadQuiz } from './routes/quizzes.js';
import { games } from './game/manager.js';
import { buildSessionReport, loadSessionFor } from './services/reports.js';
import { challenge, SCOPE, verifyAccessToken } from './oauth.js';

const url = (p) => `${config.publicBaseUrl}${p}`;
const text = (obj) => ({ content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }] });
const fail = (msg) => ({ isError: true, content: [{ type: 'text', text: msg }] });

const questionShape = z.object({
  text: z.string().describe('Savol matni (500 belgigacha)'),
  options: z.array(z.string()).length(4).describe('Aynan 4 ta javob varianti (har biri 200 belgigacha), takrorlanmasin'),
  correct_index: z.number().int().min(0).max(3).describe('To‘g‘ri javob indeksi: 0–3'),
  explanation: z.string().optional().describe('Nega shu javob to‘g‘ri – 1–2 gap (ixtiyoriy)'),
  time_limit: z.number().int().min(5).max(240).optional().describe('Savolga vaqt, soniya (standart 20)'),
  points: z.number().int().optional().describe(`Ball: ${POINT_VALUES.join(', ')} (standart 1000)`),
});
const toQuestion = (q) => ({ text: q.text, options: q.options, correctIndex: q.correct_index, explanation: q.explanation ?? '', timeLimit: q.time_limit ?? 20, points: q.points ?? 1000 });
const quizOut = (q) => ({ id: q.id, title: q.title, description: q.description, language: q.language, difficulty: q.difficulty, question_count: q.questions?.length ?? q.questionCount, edit_url: url(`/quizzes/${q.id}`) });

function buildServer(user) {
  const server = new McpServer({ name: 'quizpro', title: 'QuizPro', version: '1.0.0' }, {
    instructions: 'QuizPro – jonli viktorina platformasi (foog.uz/quizpro). Siz o‘qituvchining hisobida ishlaysiz: quizlarini ko‘rish, yangi quiz yaratish (savollarni o‘zingiz tuzasiz), tahrirlash va o‘yin ochish (PIN). '
      + 'Har bir savolda aynan 4 ta variant va bitta to‘g‘ri javob bo‘lsin; variantlar qisqa, aniq va bir-biriga o‘xshash darajada ishonarli bo‘lsin. O‘yinni o‘qituvchi host_url sahifasida boshlaydi – PIN va host_url ni unga ayting.',
  });

  server.registerTool('list_quizzes', {
    title: 'Quizlar ro‘yxati',
    description: 'O‘qituvchining quizlari (eng oxirgi o‘zgarganlari birinchi). Nomi bo‘yicha qidirish mumkin.',
    inputSchema: { search: z.string().max(100).optional().describe('Nomida shu matn bo‘lgan quizlar') },
    annotations: { readOnlyHint: true },
  }, async ({ search }) => {
    const { rows } = await query(
      `SELECT q.id, q.title, q.description, q.language, q.difficulty, q.updated_at,
              (SELECT count(*)::int FROM questions WHERE quiz_id = q.id) AS question_count,
              (SELECT count(*)::int FROM game_sessions WHERE quiz_id = q.id AND status = 'finished') AS times_played
       FROM quizzes q WHERE q.owner_id = $1 AND ($2 = '' OR q.title ILIKE '%' || $2 || '%') ORDER BY q.updated_at DESC LIMIT 100`,
      [user.id, (search || '').trim()],
    );
    return text({ quizzes: rows.map((r) => ({ ...r, edit_url: url(`/quizzes/${r.id}`) })) });
  });

  server.registerTool('get_quiz', {
    title: 'Quizni ko‘rish',
    description: 'Quizning barcha savollari, variantlari va to‘g‘ri javoblari.',
    inputSchema: { quiz_id: z.string().uuid() },
    annotations: { readOnlyHint: true },
  }, async ({ quiz_id }) => {
    const q = await loadQuiz(user, quiz_id);
    return text({ ...quizOut(q), questions: q.questions.map((x, i) => ({ index: i, text: x.text, options: x.options, correct_index: x.correctIndex, explanation: x.explanation, time_limit: x.timeLimit, points: x.points })) });
  });

  server.registerTool('create_quiz', {
    title: 'Quiz yaratish',
    description: 'Yangi quiz yaratadi va QuizPro’ga saqlaydi. Savollarni siz tuzasiz (1–100 ta). Natijada quiz id va tahrirlash havolasi qaytadi.',
    inputSchema: {
      title: z.string().min(1).max(150).describe('Quiz nomi'),
      description: z.string().max(1000).optional(),
      language: z.enum(['uz', 'ru', 'en']).default('uz').describe('Savollar tili'),
      difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
      questions: z.array(questionShape).min(1).max(100),
    },
  }, async (a) => {
    const parsed = quizSchema.safeParse({ title: a.title, description: a.description ?? '', language: a.language, difficulty: a.difficulty, source: 'manual', questions: a.questions.map(toQuestion) });
    if (!parsed.success) return fail(`Quiz noto‘g‘ri: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    const dup = parsed.data.questions.findIndex((q) => new Set(q.options.map((o) => o.toLowerCase())).size !== 4);
    if (dup >= 0) return fail(`${dup + 1}-savolda variantlar takrorlangan – 4 ta har xil variant bo‘lsin.`);
    const id = await withTransaction((c) => insertQuiz(c, user.id, parsed.data));
    const q = await loadQuiz(user, id);
    return text({ created: true, ...quizOut(q), next: 'O‘yin ochish uchun start_game ni chaqiring yoki o‘qituvchiga edit_url ni bering.' });
  });

  server.registerTool('update_quiz', {
    title: 'Quizni tahrirlash',
    description: 'Quiz nomi, tavsifi, tili yoki qiyinligini o‘zgartiradi. questions berilsa – BARCHA savollar shu ro‘yxatga ALMASHTIRILADI (avval get_quiz bilan oling).',
    inputSchema: {
      quiz_id: z.string().uuid(),
      title: z.string().min(1).max(150).optional(),
      description: z.string().max(1000).optional(),
      language: z.enum(['uz', 'ru', 'en']).optional(),
      difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
      questions: z.array(questionShape).min(1).max(100).optional(),
    },
    annotations: { destructiveHint: true, idempotentHint: true },
  }, async (a) => {
    const cur = await loadQuiz(user, a.quiz_id);
    const parsed = quizSchema.safeParse({
      title: a.title ?? cur.title, description: a.description ?? cur.description, language: a.language ?? cur.language, difficulty: a.difficulty ?? cur.difficulty,
      source: cur.source, questions: a.questions ? a.questions.map(toQuestion) : cur.questions,
    });
    if (!parsed.success) return fail(`Ma’lumot noto‘g‘ri: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    const d = parsed.data;
    await withTransaction(async (c) => {
      await c.query('UPDATE quizzes SET title=$2, description=$3, language=$4, difficulty=$5, updated_at=now() WHERE id=$1', [cur.id, d.title, d.description, d.language, d.difficulty]);
      if (a.questions) {
        await c.query('DELETE FROM questions WHERE quiz_id = $1', [cur.id]);
        await insertQuestions(c, cur.id, d.questions);
      }
    });
    return text({ updated: true, ...quizOut(await loadQuiz(user, cur.id)) });
  });

  server.registerTool('add_questions', {
    title: 'Savol qo‘shish',
    description: 'Mavjud quizning oxiriga yangi savollar qo‘shadi (eski savollar o‘zgarmaydi).',
    inputSchema: { quiz_id: z.string().uuid(), questions: z.array(questionShape).min(1).max(50) },
  }, async ({ quiz_id, questions }) => {
    const cur = await loadQuiz(user, quiz_id);
    if (cur.questions.length + questions.length > 100) return fail('Quizda ko‘pi bilan 100 ta savol bo‘lishi mumkin.');
    const parsed = quizSchema.shape.questions.safeParse(questions.map(toQuestion));
    if (!parsed.success) return fail(`Savollar noto‘g‘ri: ${parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    await withTransaction(async (c) => {
      await insertQuestions(c, cur.id, parsed.data, cur.questions.length);
      await c.query('UPDATE quizzes SET updated_at = now() WHERE id = $1', [cur.id]);
    });
    return text({ added: parsed.data.length, ...quizOut(await loadQuiz(user, cur.id)) });
  });

  server.registerTool('start_game', {
    title: 'O‘yin ochish (PIN)',
    description: 'Quiz bo‘yicha jonli o‘yin lobbysini ochadi va 6 xonali PIN qaytaradi. O‘qituvchi host_url ni ekranda ochib, o‘yinchilar qo‘shilgach «Boshlash»ni bosadi. O‘yinchilar join_url orqali qo‘shiladi.',
    inputSchema: {
      quiz_id: z.string().uuid(),
      mode: z.enum(['classic', 'accuracy', 'blitz']).default('classic').describe('classic – tezlik + aniqlik; accuracy – faqat to‘g‘rilik; blitz – yarim vaqt'),
      pace: z.enum(['self', 'live']).default('self').describe('self – har kim o‘z tezligida (javob berishi bilan keyingi savol, tugatgan natijalarni ko‘radi); live – hamma birga, boshlovchi ekrani bo‘yicha'),
      auto: z.boolean().default(true).describe('Faqat live: vaqt tugasa yoki hamma javob bersa, o‘yin o‘zi keyingi savolga o‘tadi'),
    },
  }, async ({ quiz_id, mode, pace, auto }) => {
    const quiz = await loadQuiz(user, quiz_id);
    const game = await games.createGame({ host: user, quiz, mode, auto, pace });
    return text({ pin: game.pin, session_id: game.sessionId, host_url: url(`/host/${game.sessionId}`), join_url: url(`/join?pin=${game.pin}`), note: 'O‘yinni host_url sahifasida o‘qituvchi boshqaradi (tizimga kirgan holda).' });
  });

  server.registerTool('list_games', {
    title: 'O‘tkazilgan o‘yinlar',
    description: 'O‘qituvchining so‘nggi o‘yinlari: holati, ishtirokchilar soni va o‘rtacha aniqlik.',
    inputSchema: { limit: z.number().int().min(1).max(50).default(10) },
    annotations: { readOnlyHint: true },
  }, async ({ limit }) => {
    const { rows } = await query(
      `SELECT s.id AS session_id, s.pin, s.mode, s.status, s.quiz_title, s.created_at, s.ended_at,
              (SELECT count(*)::int FROM players WHERE session_id = s.id AND NOT kicked) AS players
       FROM game_sessions s WHERE s.host_id = $1 AND s.status IN ('finished','running','lobby') ORDER BY s.created_at DESC LIMIT $2`,
      [user.id, limit],
    );
    return text({ games: rows.map((r) => ({ ...r, results_url: url(`/results/${r.session_id}`) })) });
  });

  server.registerTool('get_game_results', {
    title: 'O‘yin natijalari',
    description: 'O‘yin tahlili: ishtirokchilar reytingi va har bir savol bo‘yicha statistika (eng qiyin savollar).',
    inputSchema: { session_id: z.string().uuid() },
    annotations: { readOnlyHint: true },
  }, async ({ session_id }) => {
    const report = await buildSessionReport(await loadSessionFor(user, session_id));
    return text({ ...report, results_url: url(`/results/${session_id}`) });
  });

  return server;
}

// ---------------------------------------------------------------- HTTP
export const mcpRouter = Router();
mcpRouter.use(cors({ origin: true, exposedHeaders: ['WWW-Authenticate', 'Mcp-Session-Id', 'Mcp-Protocol-Version'], allowedHeaders: ['Authorization', 'Content-Type', 'Accept', 'Mcp-Protocol-Version', 'Mcp-Session-Id', 'Last-Event-ID'] }));

async function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const info = h.startsWith('Bearer ') ? await verifyAccessToken(h.slice(7)) : null;
  if (!info) {
    challenge(res, h ? 'invalid_token' : undefined);
    return res.status(401).json({ error: h ? 'invalid_token' : 'unauthorized', error_description: 'QuizPro’ga ulanish uchun avtorizatsiya kerak' });
  }
  if (!info.scope.split(' ').includes(SCOPE)) {
    challenge(res, 'insufficient_scope');
    return res.status(403).json({ error: 'insufficient_scope' });
  }
  req.mcp = info;
  next();
}

mcpRouter.post('/mcp', express.json({ limit: '2mb' }), auth, async (req, res) => {
  // Holatsiz rejim: har so'rovga yangi server va transport (sessiya saqlanmaydi)
  const server = buildServer(req.mcp.user);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on('close', () => { transport.close(); server.close(); });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    console.error('[mcp] xato', e);
    if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
  }
});
// Holatsiz server: SSE oqimi va sessiyani yopish yo'q
mcpRouter.get('/mcp', auth, (_req, res) => res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null }));
mcpRouter.delete('/mcp', auth, (_req, res) => res.status(405).set('Allow', 'POST').end());
