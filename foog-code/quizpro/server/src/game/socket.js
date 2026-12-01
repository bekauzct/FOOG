import { z } from 'zod';
import { userFromToken } from '../middleware/auth.js';
import { nicknameSchema, pinSchema } from '../schemas.js';
import { games } from './manager.js';

const joinSchema = z.object({ pin: pinSchema, nickname: nicknameSchema });
const rejoinSchema = z.object({ pin: pinSchema, playerId: z.string().uuid(), token: z.string().min(10).max(100) });
const answerSchema = z.object({ index: z.number().int().min(0).max(3) });
const hostJoinSchema = z.object({ sessionId: z.string().uuid() });
const kickSchema = z.object({ playerId: z.string().uuid() });

/** Simple per-socket flood protection: max `limit` events per second. */
function floodGuard(socket, limit = 15) {
  let count = 0;
  let windowStart = Date.now();
  return () => {
    const now = Date.now();
    if (now - windowStart > 1000) { windowStart = now; count = 0; }
    return ++count <= limit;
  };
}

/** Wraps a handler: validates the ack callback, catches errors, applies flood guard. */
function handler(socket, allow, fn) {
  return async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (!allow()) return reply({ error: 'Juda koʻp soʻrov' });
    try {
      reply((await fn(payload ?? {})) ?? { ok: true });
    } catch (err) {
      if (err instanceof z.ZodError) return reply({ error: err.issues[0]?.message || 'Notoʻgʻri maʼlumot' });
      console.error('[socket] handler error', err);
      reply({ error: 'Server xatosi' });
    }
  };
}

export function registerSocketHandlers(io) {
  games.init(io);

  io.use(async (socket, next) => {
    socket.data.user = await userFromToken(socket.handshake.auth?.token);
    next();
  });

  io.on('connection', (socket) => {
    const allow = floodGuard(socket);
    const on = (event, fn) => socket.on(event, handler(socket, allow, fn));

    // ─────────── host events ───────────
    const hostOn = (event, fn) =>
      on(event, async (p) => {
        const game = socket.data.hostPin && games.get(socket.data.hostPin);
        if (!game) return { error: 'Oʻyin topilmadi' };
        return fn(game, p);
      });

    on('host:join', async (p) => {
      const { sessionId } = hostJoinSchema.parse(p);
      const user = socket.data.user;
      if (!user) return { error: 'Avtorizatsiya talab qilinadi' };
      const game = games.getBySession(sessionId);
      if (!game) return { error: 'Oʻyin topilmadi yoki tugagan' };
      if (game.hostId !== user.id && user.role !== 'admin') return { error: 'Bu sizning oʻyiningiz emas' };
      socket.data.hostPin = game.pin;
      game.hostConnected(socket);
      return { ok: true, state: game.hostSnapshot() };
    });

    hostOn('host:start', (game) => game.start());
    hostOn('host:next', (game) => game.next());
    hostOn('host:auto', (game, p) => { game.setAuto(Boolean(p?.on)); return { ok: true, auto: game.auto }; });
    hostOn('host:lock', (game, p) => { game.setLocked(Boolean(p.locked)); return { ok: true }; });
    hostOn('host:kick', (game, p) => {
      const { playerId } = kickSchema.parse(p);
      return game.kick(playerId) ? { ok: true } : { error: 'Ishtirokchi topilmadi' };
    });
    hostOn('host:end', (game) => { game.end(); return { ok: true }; });

    // ─────────── player events ───────────
    on('player:join', async (p) => {
      const { pin, nickname } = joinSchema.parse(p);
      const game = games.get(pin);
      if (!game) return { error: 'Bunday PIN bilan oʻyin topilmadi' };
      if (socket.data.playerId) return { error: 'Siz allaqachon oʻyindasiz' };
      const result = await game.addPlayer({ nickname, userId: socket.data.user?.id, socket });
      if (result.error) return result;
      return { ok: true, token: result.player.token, state: game.playerSnapshot(result.player.id) };
    });

    on('player:rejoin', async (p) => {
      const { pin, playerId, token } = rejoinSchema.parse(p);
      const game = games.get(pin);
      if (!game) return { error: 'Oʻyin topilmadi' };
      const result = game.rejoinPlayer({ playerId, token, socket });
      if (result.error) return result;
      return { ok: true, state: game.playerSnapshot(playerId) };
    });

    on('player:answer', async (p) => {
      const { index } = answerSchema.parse(p);
      const game = socket.data.pin && games.get(socket.data.pin);
      if (!game || !socket.data.playerId) return { error: 'Siz oʻyinda emassiz' };
      return game.submitAnswer(socket.data.playerId, index);
    });

    // Clock sync: client sends its time, server replies with its own.
    socket.on('time:sync', (_p, ack) => typeof ack === 'function' && ack({ serverNow: Date.now() }));

    socket.on('disconnect', () => {
      if (socket.data.hostPin) games.get(socket.data.hostPin)?.hostDisconnected(socket.id);
      if (socket.data.pin && socket.data.playerId) {
        games.get(socket.data.pin)?.playerDisconnected(socket.data.playerId, socket.id);
      }
    });

  });
}
