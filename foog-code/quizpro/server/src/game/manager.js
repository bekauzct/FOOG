import crypto from 'node:crypto';
import { query } from '../db.js';
import { config } from '../config.js';
import { HttpError } from '../middleware/errors.js';
import { Game } from './Game.js';

/** Registry of live games, indexed by PIN and by session id. */
class GameManager {
  constructor() {
    this.byPin = new Map();
    this.bySession = new Map();
    this.io = null;
  }

  init(io) { this.io = io; }

  get(pin) { return this.byPin.get(pin) || null; }
  getBySession(id) { return this.bySession.get(id) || null; }
  get liveCount() { return this.byPin.size; }

  async createGame({ host, quiz, mode, auto = true, pace = 'self' }) {
    if (!quiz.questions.length) throw new HttpError(400, 'Quizda kamida bitta savol boʻlishi kerak');
    const snapshot = {
      questions: quiz.questions.map(({ text, options, correctIndex, explanation, timeLimit, points }) => ({
        text, options, correctIndex, explanation, timeLimit, points,
      })),
    };

    // Retry on the (rare) chance of a PIN collision with another active game.
    for (let attempt = 0; attempt < 10; attempt++) {
      const pin = String(crypto.randomInt(100000, 1000000));
      if (this.byPin.has(pin)) continue;
      try {
        const { rows } = await query(
          `INSERT INTO game_sessions(quiz_id, host_id, pin, mode, quiz_title, quiz_snapshot)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [quiz.id, host.id, pin, mode, quiz.title, JSON.stringify(snapshot)],
        );
        const game = new Game({
          io: this.io,
          sessionId: rows[0].id,
          pin,
          hostId: host.id,
          title: quiz.title,
          questions: snapshot.questions,
          mode,
          maxPlayers: config.maxPlayersPerGame,
          onDispose: (g) => this.remove(g),
          auto,
          pace,
        });
        this.byPin.set(pin, game);
        this.bySession.set(game.sessionId, game);
        return game;
      } catch (err) {
        if (err.code === '23505') continue;
        throw err;
      }
    }
    throw new HttpError(503, 'Could not allocate a game PIN, try again');
  }

  remove(game) {
    game.dispose();
    if (this.byPin.get(game.pin) === game) this.byPin.delete(game.pin);
    this.bySession.delete(game.sessionId);
  }
}

export const games = new GameManager();
