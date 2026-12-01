# QuizPro — AI-powered multiplayer quiz platform

Kahoot-style live quizzes: teachers generate questions with AI (from a topic or a PDF/DOCX/TXT file), edit them, host a game with a 6-digit PIN and QR code, and players join from their phones without registering. Scores are based on accuracy and speed, with a leaderboard after every question, full analytics and PDF/Excel export.

**Stack:** Next.js 15 + Tailwind CSS · Node.js (Express 5) · PostgreSQL 16 · Socket.IO · OpenAI API · Docker + nginx

---

## Features

| Area | What it does |
|---|---|
| **Auth** | Teacher, player and admin roles · JWT · bcrypt · rate-limited login and registration |
| **AI generator** | Topic or uploaded document (PDF, DOCX, TXT ≤ 10 MB) · Uzbek, Russian or English · 1–30 questions · easy, medium or hard · time per question · returns 4 options, the correct answer and an explanation · answer order is shuffled · invalid AI output is dropped |
| **Quiz editor** | Create, edit, reorder, duplicate and delete questions · time limit (5–120 s) and points (0, 500, 1000, 2000) per question · client- and server-side validation · warns about unsaved changes |
| **Templates** | Four ready-made quizzes you can copy with one click |
| **Lobby** | Unique 6-digit PIN and QR code · live player list · kick players · lock the room |
| **Live game** | Server-authoritative timers · clock-skew correction · auto-advance when everyone has answered · host can skip · players reconnect after a reload or network drop |
| **Game modes** | **Classic**: 50–100% of the points depending on speed, plus a streak bonus · **Accuracy**: full points for every correct answer · **Blitz**: half the time, 20–100% of the points |
| **Leaderboard** | After every question, plus a final podium with confetti |
| **Analytics** | Per-player and per-question stats (correct, wrong, unanswered, accuracy, average time, answer distribution) · hardest question · dashboard with 7/30/90-day activity |
| **Export** | PDF (with Unicode fonts, so Oʻzbek and кириллица render correctly) and Excel (4 sheets, including a colour-coded answer matrix) |
| **Admin panel** | Platform stats · manage user roles and block users · end live games · moderate quizzes |
| **UX** | Responsive mobile-first player screens · animations · synthesised sound effects with a mute toggle · vibration on phones |

---

## MCP connector (Claude, ChatGPT)

QuizPro is also a remote **MCP server** at `<PUBLIC_BASE_URL>/mcp` (Streamable HTTP, stateless) protected by **OAuth 2.1**:
Protected Resource Metadata (RFC 9728), Authorization Server Metadata (RFC 8414, path-inserted issuer), Dynamic Client
Registration (RFC 7591) and Client ID Metadata Documents, Authorization Code + PKCE (S256 only), resource indicators
(RFC 8707), rotating refresh tokens with reuse detection, and revocation (RFC 7009). Teachers approve access on
`/oauth/consent` and can disconnect apps in Settings. Tools: `list_quizzes`, `get_quiz`, `create_quiz`, `update_quiz`,
`add_questions`, `start_game`, `list_games`, `get_game_results`. The client's own model writes the questions.

Set `PUBLIC_BASE_URL` to the public URL of the web app (e.g. `https://foog.uz/quizpro`); `/.well-known/oauth-*` must be
routed to the API at the domain root.

## Quick start (Docker)

```bash
cp .env.example .env
# edit .env: set POSTGRES_PASSWORD, JWT_SECRET (openssl rand -hex 32), OPENAI_API_KEY, ADMIN_EMAIL/PASSWORD
docker compose up -d --build
```

Open **http://localhost**, sign in with `ADMIN_EMAIL` / `ADMIN_PASSWORD` or register a teacher account. Players go to **http://localhost/join**.

Database migrations run automatically when the API starts.

```
browser ──► nginx :80 ─┬─ /            ► web    (Next.js :3000)
                       ├─ /api/*       ► server (Express :4000)
                       └─ /socket.io/* ► server (WebSocket)
                                           └─► db (PostgreSQL :5432)
```

---

## Local development

Requirements: Node 20+ and PostgreSQL 14+.

```bash
# 1. Database
createuser -P quizpro            # password: quizpro
createdb -O quizpro quizpro

# 2. API
cd server
cp .env.example .env             # add OPENAI_API_KEY, or set AI_MOCK=true to test without one
npm install
npm run dev                      # http://localhost:4000

# 3. Web
cd ../web
cp .env.example .env.local       # NEXT_PUBLIC_API_URL=http://localhost:4000
npm install
npm run dev                      # http://localhost:3000
```

To test multiplayer locally, open the host screen in one browser window and `/join` in other windows or on phones on the same network (use your LAN IP and add it to `CORS_ORIGINS`).

---

## Tests

```bash
cd server && npm test
```

The end-to-end suite starts the real server against PostgreSQL and drives a full game over real Socket.IO connections. It covers:

- auth validation and roles
- AI generation from a topic and from an uploaded file, plus file-type rejection
- the editor (CRUD and validation)
- PIN and nickname validation
- kicking a player and locking the lobby
- players being blocked from host actions
- every client receiving the same deadline
- the correct answer never being sent before the reveal
- speed-based scoring and the streak bonus
- rejecting double and late answers
- reconnecting mid-question, and rejecting a bad reconnect token
- the server timer ending a question
- the analytics report, PDF and Excel export, and dashboard stats
- admin-only access, and blocked users losing access immediately

---

## Environment variables

| Variable | Where | Description |
|---|---|---|
| `DATABASE_URL` | server | PostgreSQL connection string |
| `JWT_SECRET` | server | **Required in production**, at least 32 characters |
| `CORS_ORIGINS` | server | Comma-separated allowed origins |
| `OPENAI_API_KEY` | server | Used for AI generation. Kept on the server only, never sent to the browser |
| `OPENAI_MODEL` | server | Default `gpt-4o-mini`. Any chat model that supports JSON mode works |
| `AI_MOCK` | server | `true` generates placeholder questions without a key (development and tests only) |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | server | Admin account, created or promoted at startup |
| `MAX_PLAYERS_PER_GAME` | server | Default 200 |
| `MAX_UPLOAD_MB` | server | Default 10 |
| `AUTH_RATE_LIMIT` / `AI_RATE_LIMIT` | server | Login/register attempts per 15 min per IP (default 30) · AI generations per hour per user (default 30) |
| `NEXT_PUBLIC_API_URL` | web (build time) | Empty means same origin (Docker). In development, `http://localhost:4000` |

---

## API reference

All endpoints are under `/api`. Authenticated calls need `Authorization: Bearer <token>`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | – | `{name, email, password, role: teacher\|player}` |
| POST | `/auth/login` | – | `{email, password}` → `{token, user}` |
| GET | `/auth/me` | any | Current user |
| GET/POST | `/quizzes` | teacher | List (`?q=` search) / create |
| GET/PUT/DELETE | `/quizzes/:id` | owner | Read / replace / delete |
| POST | `/quizzes/:id/duplicate` | owner | Copy a quiz |
| GET | `/ai/status` | any | Whether AI is configured |
| POST | `/ai/generate` | teacher | multipart: `topic, language, count, difficulty, timeLimit, file?` → creates a quiz |
| POST | `/sessions` | teacher | `{quizId, mode}` → `{sessionId, pin}` |
| GET | `/sessions` | teacher | My sessions |
| GET | `/sessions/pin/:pin` | – | Check a PIN before joining |
| GET | `/sessions/:id/report` | host/admin | Full analytics |
| GET | `/sessions/:id/export.pdf` · `.xlsx` | host/admin | Downloads |
| GET | `/sessions/history/me` | any | A registered player's game history |
| GET | `/stats/dashboard?days=7\|30\|90` | teacher | Dashboard numbers |
| GET | `/stats/participants` | teacher | Participants grouped by nickname |
| GET | `/admin/stats` · `/admin/users` · `/admin/sessions` · `/admin/quizzes` | admin | Admin panel |
| PATCH | `/admin/users/:id` | admin | `{role?, isActive?}` |
| POST | `/admin/sessions/:id/end` | admin | Force-end a live game |
| DELETE | `/admin/quizzes/:id` | admin | Remove a quiz |

### Socket.IO events

Every client→server event takes an acknowledgement callback that returns `{ok}` or `{error}`.

| Client → server | Who | Payload |
|---|---|---|
| `host:join` | host (JWT in `auth.token`) | `{sessionId}` → state snapshot |
| `host:start` · `host:next` · `host:end` | host | – |
| `host:lock` · `host:kick` | host | `{locked}` · `{playerId}` |
| `player:join` | anyone | `{pin, nickname}` → `{token, state}` |
| `player:rejoin` | player | `{pin, playerId, token}` → `{state}` |
| `player:answer` | player | `{index: 0-3}` |
| `time:sync` | any | → `{serverNow}` |

| Server → client | Payload |
|---|---|
| `lobby:update` | players (host) or count (players) |
| `game:starting` | `{startsAt, serverNow}` |
| `game:question` | `{index, total, text, options, timeLimit, endsAt, serverNow}`. The correct answer is **not** included |
| `game:answerCount` | `{answered, players}` (host) |
| `game:reveal` | distribution, correct answer, explanation, top 5 (host) |
| `game:result` | `{correct, points, score, rank, streak, correctAnswer, explanation}` (each player) |
| `game:leaderboard` · `game:finished` | rankings and podium |
| `game:kicked` · `game:aborted` · `host:status` | – |

---

## Scoring

```
classic:  points = base × (1 − t/T ÷ 2)  + min((streak−1) × 100, 500)
blitz:    points = base × (1 − 0.8·t/T)  + streak bonus,  T halved (min 5 s)
accuracy: points = base
```

`t` is measured **on the server**, from when the question was sent to when the answer arrived, so clients can't fake their speed. Answers are accepted for up to 600 ms after the deadline to allow for network latency.

---

## Security

- The OpenAI key and the JWT secret live only in server environment variables.
- All inputs are validated with zod (REST and socket payloads). SQL is parameterised.
- helmet, CORS allow-list, a 1 MB JSON body limit, uploads checked by extension and content, and a 16 KB socket message limit.
- Rate limits on auth and AI endpoints, plus per-socket flood protection.
- bcrypt password hashes. Login timing is the same whether or not the email exists. Blocked users lose access immediately.
- Player reconnect tokens are random 192-bit values and are compared in constant time.
- The correct answer is never sent to players before the reveal.

---

## Production deployment (VPS)

1. Install Docker and the Docker Compose plugin on an Ubuntu server, and point your domain's DNS at it.
2. `git clone …`, then `cp .env.example .env` and fill it in. Set `PUBLIC_URL=https://quiz.yourdomain.uz`.
3. `docker compose up -d --build`.
4. **HTTPS.** Either put Caddy in front of nginx (Caddyfile: `quiz.yourdomain.uz { reverse_proxy localhost:80 }`, with `HTTP_PORT=8080` and `reverse_proxy localhost:8080` if Caddy uses port 80), or add certbot to nginx. WebSockets work through both.
5. **Backups:** `docker compose exec db pg_dump -U quizpro quizpro | gzip > backup_$(date +%F).sql.gz`
6. **Updates:** `git pull && docker compose up -d --build`. Migrations apply automatically.

### Scaling notes

Live game state is held in memory in the API process, which is fast and simple, and one instance comfortably handles hundreds of concurrent players. Two consequences:

- Restarting the API ends any games in progress. Finished results are already saved in PostgreSQL, and stale sessions are marked `aborted` on boot.
- To run several API instances you would need sticky sessions, the `@socket.io/redis-adapter`, and game state moved to Redis.

---

## Project structure

```
server/
  src/index.js            Express + Socket.IO bootstrap
  src/migrations/*.sql    Schema (auto-applied)
  src/routes/             auth, quizzes, ai, sessions, stats, admin
  src/game/Game.js        Game state machine: lobby → question → reveal → leaderboard → finished
  src/game/socket.js      Socket event handlers and validation
  src/services/           ai, fileParser, scoring, reports, exporter
  test/e2e.test.js        End-to-end multiplayer test
web/
  app/                    Pages: / dashboard ai quizzes/[id] sessions host/[id] join play results/[id] participants templates settings admin me
  components/             AppShell, game UI (timer, leaderboard, podium, confetti), charts, ui kit
  lib/                    api client, auth context, socket + clock sync, sound synth, templates
nginx/nginx.conf          Reverse proxy with WebSocket upgrade
docker-compose.yml
```
