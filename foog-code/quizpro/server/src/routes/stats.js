import { Router } from 'express';
import { query } from '../db.js';
import { isTeacher, requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, isTeacher);

/** Percentage change between the last 30 days and the 30 days before. */
const growth = (cur, prev) => (prev === 0 ? (cur > 0 ? 100 : 0) : Math.round(((cur - prev) / prev) * 100));

router.get('/dashboard', async (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
  const uid = req.user.id;

  const [totals, activity, answers] = await Promise.all([
    query(
      `WITH s AS (SELECT * FROM game_sessions WHERE host_id = $1 AND status = 'finished'),
            pl AS (SELECT p.*, s.ended_at FROM players p JOIN s ON s.id = p.session_id WHERE NOT p.kicked)
       SELECT
         (SELECT count(*) FROM quizzes WHERE owner_id = $1)::int AS quizzes,
         (SELECT count(*) FROM quizzes WHERE owner_id = $1 AND created_at > now() - interval '30 days')::int AS quizzes_30,
         (SELECT count(*) FROM quizzes WHERE owner_id = $1 AND created_at BETWEEN now() - interval '60 days' AND now() - interval '30 days')::int AS quizzes_prev,
         (SELECT count(*) FROM s)::int AS games,
         (SELECT count(*) FROM s WHERE ended_at > now() - interval '30 days')::int AS games_30,
         (SELECT count(*) FROM s WHERE ended_at BETWEEN now() - interval '60 days' AND now() - interval '30 days')::int AS games_prev,
         (SELECT count(*) FROM pl)::int AS participants,
         (SELECT count(*) FROM pl WHERE ended_at > now() - interval '30 days')::int AS participants_30,
         (SELECT count(*) FROM pl WHERE ended_at BETWEEN now() - interval '60 days' AND now() - interval '30 days')::int AS participants_prev`,
      [uid],
    ),
    query(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
              count(DISTINCT s.id)::int AS games,
              count(p.id)::int AS participants
       FROM generate_series(current_date - ($2::int - 1), current_date, interval '1 day') AS d(day)
       LEFT JOIN game_sessions s ON s.host_id = $1 AND s.status = 'finished' AND s.ended_at::date = d.day::date
       LEFT JOIN players p ON p.session_id = s.id AND NOT p.kicked
       GROUP BY d.day ORDER BY d.day`,
      [uid, days],
    ),
    query(
      `WITH s AS (SELECT id, jsonb_array_length(quiz_snapshot->'questions') AS nq, ended_at
                  FROM game_sessions WHERE host_id = $1 AND status = 'finished'),
            slots AS (SELECT s.id, s.ended_at, s.nq * (SELECT count(*) FROM players WHERE session_id = s.id AND NOT kicked) AS n FROM s)
       SELECT
         COALESCE((SELECT sum(n) FROM slots), 0)::int AS total_slots,
         (SELECT count(*) FROM answers a JOIN s ON s.id = a.session_id WHERE a.is_correct)::int AS correct,
         (SELECT count(*) FROM answers a JOIN s ON s.id = a.session_id WHERE NOT a.is_correct)::int AS wrong,
         COALESCE((SELECT sum(n) FROM slots WHERE ended_at > now() - interval '30 days'), 0)::int AS slots_30,
         (SELECT count(*) FROM answers a JOIN s ON s.id = a.session_id WHERE a.is_correct AND s.ended_at > now() - interval '30 days')::int AS correct_30,
         COALESCE((SELECT sum(n) FROM slots WHERE ended_at BETWEEN now() - interval '60 days' AND now() - interval '30 days'), 0)::int AS slots_prev,
         (SELECT count(*) FROM answers a JOIN s ON s.id = a.session_id WHERE a.is_correct AND s.ended_at BETWEEN now() - interval '60 days' AND now() - interval '30 days')::int AS correct_prev`,
      [uid],
    ),
  ]);

  const t = totals.rows[0];
  const a = answers.rows[0];
  const pct = (x, n) => (n ? Math.round((x / n) * 100) : 0);
  const avg = pct(a.correct, a.total_slots);

  res.json({
    totals: {
      quizzes: t.quizzes,
      quizzesGrowth: growth(t.quizzes_30, t.quizzes_prev),
      games: t.games,
      gamesGrowth: growth(t.games_30, t.games_prev),
      participants: t.participants,
      participantsGrowth: growth(t.participants_30, t.participants_prev),
      averageScore: avg,
      averageScoreDelta: pct(a.correct_30, a.slots_30) - pct(a.correct_prev, a.slots_prev),
    },
    activity: activity.rows,
    answers: {
      correct: pct(a.correct, a.total_slots),
      wrong: pct(a.wrong, a.total_slots),
      unanswered: a.total_slots ? 100 - pct(a.correct, a.total_slots) - pct(a.wrong, a.total_slots) : 0,
    },
  });
});

/** Participants across the teacher's games, grouped by nickname (case-insensitive). */
router.get('/participants', async (req, res) => {
  const { rows } = await query(
    `SELECT min(p.nickname) AS nickname,
            count(DISTINCT p.session_id)::int AS games,
            sum(p.score)::int AS total_score,
            round(avg(p.score))::int AS avg_score,
            sum(p.correct_count)::int AS correct,
            sum(jsonb_array_length(s.quiz_snapshot->'questions'))::int AS questions,
            count(*) FILTER (WHERE p.final_rank = 1)::int AS wins,
            max(s.ended_at) AS last_played
     FROM players p JOIN game_sessions s ON s.id = p.session_id
     WHERE s.host_id = $1 AND s.status = 'finished' AND NOT p.kicked
     GROUP BY lower(p.nickname)
     ORDER BY games DESC, total_score DESC
     LIMIT 500`,
    [req.user.id],
  );
  res.json({
    participants: rows.map((r) => ({ ...r, accuracy: r.questions ? Math.round((r.correct / r.questions) * 100) : 0 })),
  });
});

export default router;
