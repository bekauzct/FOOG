// Testni ulashish: o'qituvchi testini boshqa o'qituvchiga yuboradi (sayt ichida yoki havola orqali).
// Qabul qilgan o'qituvchi testning NUSXASINI oladi – keyin xohlagan vaqtida o'zi o'yin o'tkazadi.
import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from '../config.js';
import { query, withTransaction } from '../db.js';
import { isTeacher, optionalAuth, requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { insertQuiz, loadQuiz } from './quizzes.js';

const router = Router();
const uuid = z.string().uuid();
const linkUrl = (token) => `${config.publicBaseUrl}/s/${token}`;
const maskEmail = (e) => { const [u, d] = String(e).split('@'); return `${u.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(4, u.length - 2)))}@${d}`; };
const sendLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 60, keyGenerator: (req) => req.user.id, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Juda ko‘p yuborildi, birozdan keyin urinib ko‘ring' } });

async function copyQuiz(quizId, toUserId) {
  const { rows } = await query('SELECT * FROM quizzes WHERE id = $1', [quizId]);
  const src = rows[0];
  if (!src) throw new HttpError(404, 'Test topilmadi (muallif o‘chirgan bo‘lishi mumkin)');
  const qs = await query('SELECT * FROM questions WHERE quiz_id = $1 ORDER BY position', [quizId]);
  return withTransaction((c) => insertQuiz(c, toUserId, {
    title: src.title, description: src.description, language: src.language, difficulty: src.difficulty, source: 'manual',
    questions: qs.rows.map((q) => ({ text: q.text, options: q.options, correctIndex: q.correct_index, explanation: q.explanation, timeLimit: q.time_limit, points: q.points })),
  }));
}

// ---- havola (bitta test – bitta doimiy havola)
router.post('/quizzes/:id/share-link', requireAuth, isTeacher, async (req, res) => {
  const quiz = await loadQuiz(req.user, req.params.id);
  const { rows } = await query('SELECT token FROM quiz_shares WHERE quiz_id = $1 AND token IS NOT NULL', [quiz.id]);
  let token = rows[0]?.token;
  if (!token) {
    token = crypto.randomBytes(9).toString('base64url');
    await query('INSERT INTO quiz_shares(quiz_id, from_user, token) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [quiz.id, req.user.id, token]);
    token = (await query('SELECT token FROM quiz_shares WHERE quiz_id = $1 AND token IS NOT NULL', [quiz.id])).rows[0].token;
  }
  res.json({ url: linkUrl(token), token });
});

// Havola sahifasi uchun: test haqida qisqacha (javoblarsiz)
router.get('/shares/link/:token', optionalAuth, async (req, res) => {
  const { rows } = await query(
    `SELECT s.id, s.quiz_id, q.title, q.description, q.language, q.difficulty, u.name AS author,
            (SELECT count(*)::int FROM questions WHERE quiz_id = q.id) AS question_count
     FROM quiz_shares s JOIN quizzes q ON q.id = s.quiz_id JOIN users u ON u.id = s.from_user WHERE s.token = $1`,
    [String(req.params.token).slice(0, 40)],
  );
  if (!rows[0]) throw new HttpError(404, 'Havola topilmadi yoki test o‘chirilgan');
  const r = rows[0];
  res.json({ title: r.title, description: r.description, language: r.language, difficulty: r.difficulty, author: r.author, questionCount: r.question_count });
});
router.post('/shares/link/:token/accept', requireAuth, isTeacher, async (req, res) => {
  const { rows } = await query('SELECT * FROM quiz_shares WHERE token = $1', [String(req.params.token).slice(0, 40)]);
  if (!rows[0]) throw new HttpError(404, 'Havola topilmadi yoki test o‘chirilgan');
  const id = await copyQuiz(rows[0].quiz_id, req.user.id);
  await query('UPDATE quiz_shares SET copies = copies + 1 WHERE id = $1', [rows[0].id]);
  res.status(201).json({ quizId: id });
});

// ---- sayt ichida yuborish
router.get('/shares/teachers', requireAuth, isTeacher, async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 80);
  if (q.length < 2) return res.json({ teachers: [] });
  // Email to'liq yozilsa – aniq moslik; aks holda ism bo'yicha (email yashiriladi)
  const { rows } = await query(
    `SELECT id, name, email FROM users WHERE is_active AND role IN ('teacher','admin') AND id <> $1
       AND (lower(email) = $2 OR lower(name) LIKE '%' || $2 || '%') ORDER BY (lower(email) = $2) DESC, name LIMIT 8`,
    [req.user.id, q],
  );
  res.json({ teachers: rows.map((u) => ({ id: u.id, name: u.name, email: maskEmail(u.email) })) });
});
router.post('/quizzes/:id/send', requireAuth, isTeacher, sendLimiter, async (req, res) => {
  const quiz = await loadQuiz(req.user, req.params.id);
  const body = z.object({ userId: uuid, note: z.string().trim().max(300).optional() }).parse(req.body);
  const { rows } = await query(`SELECT id, name FROM users WHERE id = $1 AND is_active AND role IN ('teacher','admin')`, [body.userId]);
  if (!rows[0]) throw new HttpError(404, 'O‘qituvchi topilmadi');
  if (rows[0].id === req.user.id) throw new HttpError(400, 'O‘zingizga yubora olmaysiz');
  await query('INSERT INTO quiz_shares(quiz_id, from_user, to_user, note) VALUES ($1,$2,$3,$4)', [quiz.id, req.user.id, rows[0].id, body.note || null]);
  res.status(201).json({ ok: true, to: rows[0].name });
});
router.get('/shares/inbox', requireAuth, isTeacher, async (req, res) => {
  const { rows } = await query(
    `SELECT s.id, s.note, s.created_at, q.title, q.language, u.name AS from_name,
            (SELECT count(*)::int FROM questions WHERE quiz_id = q.id) AS question_count
     FROM quiz_shares s JOIN quizzes q ON q.id = s.quiz_id JOIN users u ON u.id = s.from_user
     WHERE s.to_user = $1 AND s.accepted_at IS NULL AND s.declined_at IS NULL ORDER BY s.created_at DESC LIMIT 50`,
    [req.user.id],
  );
  res.json({ shares: rows });
});
router.post('/shares/:id/:action', requireAuth, isTeacher, async (req, res) => {
  if (!uuid.safeParse(req.params.id).success || !['accept', 'decline'].includes(req.params.action)) throw new HttpError(404, 'Not found');
  const { rows } = await query('SELECT * FROM quiz_shares WHERE id = $1 AND to_user = $2 AND accepted_at IS NULL AND declined_at IS NULL', [req.params.id, req.user.id]);
  if (!rows[0]) throw new HttpError(404, 'Yuborilgan test topilmadi');
  if (req.params.action === 'decline') {
    await query('UPDATE quiz_shares SET declined_at = now() WHERE id = $1', [rows[0].id]);
    return res.json({ ok: true });
  }
  const id = await copyQuiz(rows[0].quiz_id, req.user.id);
  await query('UPDATE quiz_shares SET accepted_at = now(), copies = copies + 1 WHERE id = $1', [rows[0].id]);
  res.status(201).json({ quizId: id });
});

export default router;
