import { query } from '../db.js';
import { HttpError } from '../middleware/errors.js';

/** Loads a session and checks the requesting user may see it (host or admin). */
export async function loadSessionFor(user, sessionId) {
  const { rows } = await query('SELECT * FROM game_sessions WHERE id = $1', [sessionId]);
  const s = rows[0];
  if (!s) throw new HttpError(404, 'Session not found');
  if (s.host_id !== user.id && user.role !== 'admin') throw new HttpError(403, 'Not your session');
  return s;
}

/** Full analytics for a finished (or running) game session. */
export async function buildSessionReport(session) {
  const questions = session.quiz_snapshot.questions;
  const [{ rows: players }, { rows: answers }] = await Promise.all([
    query(
      `SELECT id, nickname, score, correct_count, final_rank, kicked, joined_at
       FROM players WHERE session_id = $1 ORDER BY score DESC, joined_at ASC`,
      [session.id],
    ),
    query(
      `SELECT player_id, question_index, selected_index, is_correct, response_ms, points
       FROM answers WHERE session_id = $1`,
      [session.id],
    ),
  ]);

  const active = players.filter((p) => !p.kicked);
  const byPlayer = new Map(active.map((p) => [p.id, []]));
  for (const a of answers) byPlayer.get(a.player_id)?.push(a);

  const questionStats = questions.map((q, idx) => {
    const qa = answers.filter((a) => a.question_index === idx && byPlayer.has(a.player_id));
    const distribution = [0, 0, 0, 0];
    qa.forEach((a) => distribution[a.selected_index]++);
    const correct = qa.filter((a) => a.is_correct).length;
    const avgMs = qa.length ? Math.round(qa.reduce((s, a) => s + a.response_ms, 0) / qa.length) : 0;
    return {
      index: idx,
      text: q.text,
      options: q.options,
      correctIndex: q.correctIndex,
      explanation: q.explanation,
      answered: qa.length,
      correct,
      wrong: qa.length - correct,
      unanswered: Math.max(active.length - qa.length, 0),
      accuracy: active.length ? Math.round((correct / active.length) * 100) : 0,
      avgResponseMs: avgMs,
      distribution,
    };
  });

  const total = questions.length;
  const playerStats = active.map((p, i) => {
    const pa = byPlayer.get(p.id);
    const correct = pa.filter((a) => a.is_correct).length;
    return {
      id: p.id,
      rank: p.final_rank ?? i + 1,
      nickname: p.nickname,
      score: p.score,
      correct,
      wrong: pa.length - correct,
      unanswered: total - pa.length,
      accuracy: total ? Math.round((correct / total) * 100) : 0,
      avgResponseMs: pa.length ? Math.round(pa.reduce((s, a) => s + a.response_ms, 0) / pa.length) : 0,
      answers: pa
        .sort((a, b) => a.question_index - b.question_index)
        .map((a) => ({ q: a.question_index, selected: a.selected_index, correct: a.is_correct, points: a.points, ms: a.response_ms })),
    };
  });

  const totalSlots = active.length * total;
  const totalCorrect = playerStats.reduce((s, p) => s + p.correct, 0);
  const totalWrong = playerStats.reduce((s, p) => s + p.wrong, 0);

  return {
    session: {
      id: session.id,
      pin: session.pin,
      title: session.quiz_title,
      mode: session.mode,
      status: session.status,
      quizId: session.quiz_id,
      createdAt: session.created_at,
      startedAt: session.started_at,
      endedAt: session.ended_at,
    },
    summary: {
      players: active.length,
      questions: total,
      averageAccuracy: totalSlots ? Math.round((totalCorrect / totalSlots) * 100) : 0,
      correctPct: totalSlots ? Math.round((totalCorrect / totalSlots) * 100) : 0,
      wrongPct: totalSlots ? Math.round((totalWrong / totalSlots) * 100) : 0,
      unansweredPct: totalSlots ? Math.round(((totalSlots - totalCorrect - totalWrong) / totalSlots) * 100) : 0,
      hardestQuestion: [...questionStats].sort((a, b) => a.accuracy - b.accuracy)[0]?.index ?? null,
    },
    players: playerStats,
    questions: questionStats,
  };
}
