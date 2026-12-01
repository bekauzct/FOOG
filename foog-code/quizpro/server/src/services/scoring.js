/**
 * Scoring rules.
 *
 * classic  – Kahoot-style: a correct answer earns 50–100% of the question's points,
 *            decreasing linearly with response time, plus a streak bonus.
 * accuracy – correct answers earn full points regardless of speed; no streak bonus.
 * blitz    – timers are halved and speed matters more: 20–100% of points plus streak bonus.
 */
export const STREAK_BONUS = 100;
export const STREAK_BONUS_MAX = 500;

export function effectiveTimeLimit(mode, timeLimit) {
  return mode === 'blitz' ? Math.max(5, Math.round(timeLimit / 2)) : timeLimit;
}

export function calculatePoints({ mode, correct, responseMs, timeLimitSec, basePoints, streak }) {
  if (!correct || basePoints === 0) return 0;
  const limitMs = timeLimitSec * 1000;
  const ratio = Math.min(Math.max(responseMs / limitMs, 0), 1);

  let points;
  if (mode === 'accuracy') {
    points = basePoints;
  } else if (mode === 'blitz') {
    points = basePoints * (1 - ratio * 0.8);
  } else {
    points = basePoints * (1 - ratio / 2);
  }

  // `streak` is the number of consecutive correct answers including this one.
  const bonus = mode === 'accuracy' ? 0 : Math.min((streak - 1) * STREAK_BONUS, STREAK_BONUS_MAX);
  return Math.round(points) + Math.max(bonus, 0);
}
