import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../db.js';
import { quizSchema } from '../schemas.js';
import { isTeacher, requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';

const router = Router();
router.use(requireAuth, isTeacher);

const uuid = z.string().uuid();

const mapQuestion = (q) => ({
  id: q.id,
  text: q.text,
  options: q.options,
  correctIndex: q.correct_index,
  explanation: q.explanation,
  timeLimit: q.time_limit,
  points: q.points,
});

const mapQuiz = (q) => ({
  id: q.id,
  title: q.title,
  description: q.description,
  language: q.language,
  difficulty: q.difficulty,
  source: q.source,
  createdAt: q.created_at,
  updatedAt: q.updated_at,
  questionCount: q.question_count !== undefined ? Number(q.question_count) : undefined,
  playCount: q.play_count !== undefined ? Number(q.play_count) : undefined,
});

export async function loadQuiz(user, id) {
  if (!uuid.safeParse(id).success) throw new HttpError(404, 'Quiz not found');
  const { rows } = await query('SELECT * FROM quizzes WHERE id = $1', [id]);
  const quiz = rows[0];
  if (!quiz) throw new HttpError(404, 'Quiz not found');
  if (quiz.owner_id !== user.id && user.role !== 'admin') throw new HttpError(403, 'Not your quiz');
  const qs = await query('SELECT * FROM questions WHERE quiz_id = $1 ORDER BY position', [id]);
  return { ...mapQuiz(quiz), ownerId: quiz.owner_id, questions: qs.rows.map(mapQuestion) };
}

export async function insertQuiz(client, ownerId, data) {
  const { rows } = await client.query(
    `INSERT INTO quizzes(owner_id, title, description, language, difficulty, source)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [ownerId, data.title, data.description, data.language, data.difficulty, data.source],
  );
  await insertQuestions(client, rows[0].id, data.questions);
  return rows[0].id;
}

export async function insertQuestions(client, quizId, questions, start = 0) {
  for (const [j, q] of questions.entries()) {
    const i = start + j;
    await client.query(
      `INSERT INTO questions(quiz_id, position, text, options, correct_index, explanation, time_limit, points)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [quizId, i, q.text, JSON.stringify(q.options), q.correctIndex, q.explanation, q.timeLimit, q.points],
    );
  }
}

router.get('/', async (req, res) => {
  const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const { rows } = await query(
    `SELECT q.*,
            (SELECT count(*) FROM questions WHERE quiz_id = q.id) AS question_count,
            (SELECT count(*) FROM game_sessions WHERE quiz_id = q.id AND status = 'finished') AS play_count
     FROM quizzes q
     WHERE q.owner_id = $1 AND ($2 = '' OR q.title ILIKE '%' || $2 || '%')
     ORDER BY q.updated_at DESC`,
    [req.user.id, search],
  );
  res.json({ quizzes: rows.map(mapQuiz) });
});

router.get('/:id', async (req, res) => {
  res.json({ quiz: await loadQuiz(req.user, req.params.id) });
});

router.post('/', async (req, res) => {
  const data = quizSchema.parse(req.body);
  const id = await withTransaction((c) => insertQuiz(c, req.user.id, data));
  res.status(201).json({ quiz: await loadQuiz(req.user, id) });
});

router.put('/:id', async (req, res) => {
  await loadQuiz(req.user, req.params.id);
  const data = quizSchema.parse(req.body);
  await withTransaction(async (c) => {
    await c.query(
      `UPDATE quizzes SET title=$2, description=$3, language=$4, difficulty=$5, updated_at=now() WHERE id=$1`,
      [req.params.id, data.title, data.description, data.language, data.difficulty],
    );
    await c.query('DELETE FROM questions WHERE quiz_id = $1', [req.params.id]);
    await insertQuestions(c, req.params.id, data.questions);
  });
  res.json({ quiz: await loadQuiz(req.user, req.params.id) });
});

router.post('/:id/duplicate', async (req, res) => {
  const src = await loadQuiz(req.user, req.params.id);
  const id = await withTransaction((c) =>
    insertQuiz(c, req.user.id, { ...src, title: `${src.title} (nusxa)`.slice(0, 150), source: 'manual' }),
  );
  res.status(201).json({ quiz: await loadQuiz(req.user, id) });
});

router.delete('/:id', async (req, res) => {
  await loadQuiz(req.user, req.params.id);
  await query('DELETE FROM quizzes WHERE id = $1', [req.params.id]);
  res.status(204).end();
});

export default router;
