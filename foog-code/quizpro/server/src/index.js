import http from 'node:http';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { Server } from 'socket.io';
import { config } from './config.js';
import { pool } from './db.js';
import { abortStaleSessions, migrate, seedAdmin } from './migrate.js';
import { errorHandler, notFound } from './middleware/errors.js';
import authRoutes from './routes/auth.js';
import quizRoutes from './routes/quizzes.js';
import aiRoutes from './routes/ai.js';
import sessionRoutes from './routes/sessions.js';
import statsRoutes from './routes/stats.js';
import adminRoutes from './routes/admin.js';
import shareRoutes from './routes/shares.js';
import { registerSocketHandlers } from './game/socket.js';
import { games } from './game/manager.js';
import { oauthRouter, wellKnownRouter } from './oauth.js';
import { mcpRouter } from './mcp.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  // MCP va OAuth: tashqi mijozlar (Claude, ChatGPT, MCP Inspector) uchun ochiq CORS – umumiy cheklangan CORS’dan oldin
  app.use(wellKnownRouter);
  app.use(mcpRouter);
  app.use('/api/oauth', oauthRouter);
  app.use(cors({ origin: config.corsOrigins, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true, liveGames: games.liveCount });
  });
  app.use('/api/auth', authRoutes);
  app.use('/api/quizzes', quizRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/sessions', sessionRoutes);
  app.use('/api/stats', statsRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', shareRoutes);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

export async function start(port = config.port) {
  await migrate();
  await seedAdmin();
  await abortStaleSessions();

  const app = createApp();
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: config.corsOrigins, credentials: true },
    pingInterval: 10_000,
    pingTimeout: 8_000,
    maxHttpBufferSize: 16 * 1024,
  });
  registerSocketHandlers(io);

  await new Promise((resolve) => server.listen(port, resolve));
  console.log(`[server] QuizPro API listening on :${server.address().port}`);
  return { server, io };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  start().catch((err) => {
    console.error('[server] failed to start', err);
    process.exit(1);
  });
  const shutdown = () => {
    console.log('[server] shutting down');
    pool.end().finally(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
