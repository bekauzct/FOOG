import { Router } from 'express';
import { z } from 'zod';
import { query } from '../db.js';
import { isAdmin, requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { games } from '../game/manager.js';

const router = Router();
router.use(requireAuth, isAdmin);

router.get('/stats', async (_req, res) => {
  const { rows } = await query(`SELECT
      (SELECT count(*) FROM users)::int AS users,
      (SELECT count(*) FROM users WHERE role = 'teacher')::int AS teachers,
      (SELECT count(*) FROM users WHERE role = 'player')::int AS players_registered,
      (SELECT count(*) FROM quizzes)::int AS quizzes,
      (SELECT count(*) FROM game_sessions WHERE status = 'finished')::int AS games,
      (SELECT count(*) FROM players)::int AS participants,
      (SELECT count(*) FROM answers)::int AS answers,
      (SELECT count(*) FROM users WHERE created_at > now() - interval '7 days')::int AS new_users_7d`);
  res.json({ stats: { ...rows[0], liveGames: games.liveCount } });
});

router.get('/users', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const { rows } = await query(
    `SELECT u.id, u.name, u.email, u.role, u.is_active, u.created_at,
            (SELECT count(*) FROM quizzes WHERE owner_id = u.id)::int AS quizzes,
            (SELECT count(*) FROM game_sessions WHERE host_id = u.id AND status = 'finished')::int AS games
     FROM users u
     WHERE $1 = '' OR u.name ILIKE '%' || $1 || '%' OR u.email ILIKE '%' || $1 || '%'
     ORDER BY u.created_at DESC LIMIT 200`,
    [q],
  );
  res.json({ users: rows });
});

const updateSchema = z.object({
  role: z.enum(['teacher', 'player', 'admin']).optional(),
  isActive: z.boolean().optional(),
});

router.patch('/users/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  const data = updateSchema.parse(req.body);
  if (id === req.user.id && (data.role && data.role !== 'admin' || data.isActive === false)) {
    throw new HttpError(400, 'You cannot demote or disable your own account');
  }
  const { rows } = await query(
    `UPDATE users SET role = COALESCE($2, role), is_active = COALESCE($3, is_active)
     WHERE id = $1 RETURNING id, name, email, role, is_active`,
    [id, data.role ?? null, data.isActive ?? null],
  );
  if (!rows[0]) throw new HttpError(404, 'User not found');
  res.json({ user: rows[0] });
});

router.get('/sessions', async (_req, res) => {
  const { rows } = await query(
    `SELECT s.id, s.pin, s.mode, s.status, s.quiz_title, s.created_at, s.ended_at, u.name AS host_name,
            (SELECT count(*) FROM players WHERE session_id = s.id)::int AS players
     FROM game_sessions s JOIN users u ON u.id = s.host_id
     ORDER BY s.created_at DESC LIMIT 100`,
  );
  res.json({ sessions: rows.map((r) => ({ ...r, live: games.getBySession(r.id) != null })) });
});

router.post('/sessions/:id/end', async (req, res) => {
  const game = games.getBySession(z.string().uuid().parse(req.params.id));
  if (!game) throw new HttpError(404, 'Game is not live');
  game.end();
  res.json({ ok: true });
});

router.get('/quizzes', async (_req, res) => {
  const { rows } = await query(
    `SELECT q.id, q.title, q.language, q.difficulty, q.source, q.created_at, u.name AS owner_name,
            (SELECT count(*) FROM questions WHERE quiz_id = q.id)::int AS questions
     FROM quizzes q JOIN users u ON u.id = q.owner_id ORDER BY q.created_at DESC LIMIT 200`,
  );
  res.json({ quizzes: rows });
});

router.delete('/quizzes/:id', async (req, res) => {
  const id = z.string().uuid().parse(req.params.id);
  await query('DELETE FROM quizzes WHERE id = $1', [id]);
  res.status(204).end();
});

export default router;
