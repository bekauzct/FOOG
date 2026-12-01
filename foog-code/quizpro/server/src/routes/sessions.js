import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { createSessionSchema, pinSchema } from '../schemas.js';
import { isTeacher, requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { games } from '../game/manager.js';
import { buildSessionReport, loadSessionFor } from '../services/reports.js';
import { reportToExcel, reportToPdf, safeFilename } from '../services/exporter.js';
import { loadQuiz } from './quizzes.js';

const router = Router();
const uuid = z.string().uuid();

// Public: lets the join page check a PIN before asking for a nickname.
router.get('/pin/:pin', (req, res) => {
  const pin = pinSchema.safeParse(req.params.pin);
  const game = pin.success ? games.get(pin.data) : null;
  if (!game || game.isOver) throw new HttpError(404, 'Bunday PIN bilan oʻyin topilmadi');
  res.json({ title: game.title, phase: game.phase, locked: game.locked, players: game.activePlayers.length });
});

router.use(requireAuth);

// Logged-in players: their own game history.
router.get('/history/me', async (req, res) => {
  const { rows } = await query(
    `SELECT p.id, p.nickname, p.score, p.correct_count, p.final_rank, s.quiz_title, s.ended_at,
            jsonb_array_length(s.quiz_snapshot->'questions') AS total_questions,
            (SELECT count(*) FROM players WHERE session_id = s.id AND NOT kicked) AS total_players
     FROM players p JOIN game_sessions s ON s.id = p.session_id
     WHERE p.user_id = $1 AND s.status = 'finished' AND NOT p.kicked
     ORDER BY s.ended_at DESC LIMIT 50`,
    [req.user.id],
  );
  res.json({ history: rows });
});

router.use(isTeacher);

router.post('/', async (req, res) => {
  const { quizId, mode, auto, pace } = createSessionSchema.parse(req.body);
  const quiz = await loadQuiz(req.user, quizId);
  const game = await games.createGame({ host: req.user, quiz, mode, auto, pace });
  res.status(201).json({ sessionId: game.sessionId, pin: game.pin });
});

router.get('/', async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 100);
  const { rows } = await query(
    `SELECT s.id, s.pin, s.mode, s.status, s.quiz_title, s.created_at, s.started_at, s.ended_at,
            (SELECT count(*) FROM players WHERE session_id = s.id AND NOT kicked)::int AS players,
            (SELECT CASE WHEN count(*) = 0 THEN 0 ELSE round(100.0 * count(*) FILTER (WHERE is_correct) /
                    (jsonb_array_length(s.quiz_snapshot->'questions') *
                     GREATEST((SELECT count(*) FROM players WHERE session_id = s.id AND NOT kicked), 1))) END
             FROM answers WHERE session_id = s.id)::int AS avg_accuracy
     FROM game_sessions s
     WHERE s.host_id = $1 AND s.status IN ('finished', 'running', 'lobby')
     ORDER BY s.created_at DESC LIMIT $2`,
    [req.user.id, limit],
  );
  res.json({ sessions: rows.map((r) => ({ ...r, live: games.getBySession(r.id) != null })) });
});

async function reportFor(req) {
  if (!uuid.safeParse(req.params.id).success) throw new HttpError(404, 'Session not found');
  const session = await loadSessionFor(req.user, req.params.id);
  return buildSessionReport(session);
}

router.get('/:id/report', async (req, res) => {
  res.json({ report: await reportFor(req) });
});

router.get('/:id/export.xlsx', async (req, res) => {
  const report = await reportFor(req);
  const buf = await reportToExcel(report);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename(report.session.title))}.xlsx`);
  res.send(Buffer.from(buf));
});

router.get('/:id/export.pdf', async (req, res) => {
  const report = await reportFor(req);
  const buf = await reportToPdf(report);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeFilename(report.session.title))}.pdf`);
  res.send(buf);
});

export default router;
