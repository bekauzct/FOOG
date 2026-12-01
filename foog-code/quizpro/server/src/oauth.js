// MCP uchun OAuth 2.1 avtorizatsiya serveri (MCP Authorization spetsifikatsiyasi bo'yicha):
//  - RFC 9728 Protected Resource Metadata, RFC 8414 Authorization Server Metadata
//  - RFC 7591 Dynamic Client Registration va Client ID Metadata Document (client_id = https URL)
//  - Authorization Code + PKCE (faqat S256), RFC 8707 resource indikatori, refresh token rotatsiyasi, RFC 7009 revoke
// Ruxsat sahifasi Next.js’da (/oauth/consent): o'qituvchi QuizPro hisobi bilan kirib, ilovaga ruxsat beradi.
import crypto from 'node:crypto';
import express, { Router } from 'express';
import cors from 'cors';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { config } from './config.js';
import { query, withTransaction } from './db.js';
import { isTeacher, requireAuth } from './middleware/auth.js';
import { HttpError } from './middleware/errors.js';

export const SCOPE = 'quizpro';
const ACCESS_TTL = 60 * 60; // 1 soat
const REFRESH_TTL_DAYS = 60;
const CODE_TTL_MS = 5 * 60 * 1000;
const REQUEST_TTL_MS = 15 * 60 * 1000;

// ---------------------------------------------------------------- manzillar
const base = () => new URL(config.publicBaseUrl);
export const issuer = () => config.publicBaseUrl;
export const resourceUrl = () => `${config.publicBaseUrl}/mcp`;
const pathOf = (u) => { const p = new URL(u).pathname.replace(/\/$/, ''); return p === '' ? '' : p; };
export const prmUrl = () => `${base().origin}/.well-known/oauth-protected-resource${pathOf(resourceUrl())}`;
const endpoint = (p) => `${config.publicBaseUrl}/api/oauth/${p}`;

export function asMetadata() {
  return {
    issuer: issuer(),
    authorization_endpoint: endpoint('authorize'),
    token_endpoint: endpoint('token'),
    registration_endpoint: endpoint('register'),
    revocation_endpoint: endpoint('revoke'),
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    revocation_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    scopes_supported: [SCOPE],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${config.publicBaseUrl}/settings`,
  };
}
export const prMetadata = () => ({
  resource: resourceUrl(),
  authorization_servers: [issuer()],
  scopes_supported: [SCOPE],
  bearer_methods_supported: ['header'],
  resource_name: 'QuizPro',
  resource_documentation: `${config.publicBaseUrl}/settings`,
});

// ---------------------------------------------------------------- yordamchilar
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const rnd = (n = 32) => crypto.randomBytes(n).toString('base64url');
const atSecret = () => crypto.createHash('sha256').update(`${config.jwtSecret}:mcp-oauth-access`).digest();
const safeEq = (a, b) => { const A = Buffer.from(a), B = Buffer.from(b); return A.length === B.length && crypto.timingSafeEqual(A, B); };

class OAuthError extends Error {
  // revokeGrant: tranzaksiya orqaga qaytgandan KEYIN bekor qilinadigan ruxsat (qayta ishlatilgan kod/refresh token)
  constructor(code, description, status = 400, revokeGrant = null) { super(description); this.code = code; this.status = status; this.revokeGrant = revokeGrant; }
}
const oauthErr = (res, e) => res.status(e.status || 400).set('Cache-Control', 'no-store').json({ error: e.code, error_description: e.message });

const isLoopback = (u) => u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
function validRedirect(raw) {
  try {
    const u = new URL(raw);
    if (u.hash) return false;
    if (u.protocol === 'https:' || isLoopback(u)) return true;
    // Mobil/desktop ilovalarning maxsus sxemalari (masalan cursor://), lekin javascript: va data: emas
    return /^[a-z][a-z0-9+.-]*:$/.test(u.protocol) && !['javascript:', 'data:', 'file:', 'http:', 'vbscript:'].includes(u.protocol);
  } catch { return false; }
}
// Ro'yxatdagi manzil bilan aniq mos kelishi kerak; loopback uchun port farq qilishi mumkin (RFC 8252)
function redirectAllowed(client, raw) {
  const list = client.redirect_uris;
  if (list.includes(raw)) return true;
  try {
    const u = new URL(raw);
    if (!isLoopback(u)) return false;
    return list.some((r) => { try { const x = new URL(r); return isLoopback(x) && x.hostname === u.hostname && x.pathname === u.pathname && x.search === u.search; } catch { return false; } });
  } catch { return false; }
}

// Client ID Metadata Document: client_id – mijoz o'zi joylagan JSON hujjat manzili
async function fetchCimd(clientId) {
  let u;
  try { u = new URL(clientId); } catch { return null; }
  if (u.protocol !== 'https:' || u.pathname === '/' || u.username || u.password || u.hash) return null;
  // Ichki tarmoqqa so'rov yuborilmasin (SSRF)
  const h = u.hostname;
  if (h === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':') || h.endsWith('.local') || h.endsWith('.internal')) return null;
  try {
    const r = await fetch(u, { redirect: 'error', signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    const text = await r.text();
    if (text.length > 64 * 1024) return null;
    const doc = JSON.parse(text);
    if (doc.client_id !== clientId || !Array.isArray(doc.redirect_uris) || !doc.redirect_uris.length || !doc.redirect_uris.every(validRedirect)) return null;
    if (doc.token_endpoint_auth_method && doc.token_endpoint_auth_method !== 'none') return null;
    return { name: String(doc.client_name || u.hostname).slice(0, 100), redirect_uris: doc.redirect_uris.slice(0, 20), client_uri: typeof doc.client_uri === 'string' ? doc.client_uri.slice(0, 300) : null };
  } catch { return null; }
}

async function getClient(clientId) {
  if (!clientId || typeof clientId !== 'string' || clientId.length > 500) return null;
  const { rows } = await query('SELECT * FROM oauth_clients WHERE id = $1', [clientId]);
  let c = rows[0];
  const stale = c?.is_cimd && (!c.fetched_at || Date.now() - new Date(c.fetched_at).getTime() > 24 * 3600 * 1000);
  if ((!c || stale) && clientId.startsWith('https://')) {
    const doc = await fetchCimd(clientId);
    if (doc) {
      const r = await query(
        `INSERT INTO oauth_clients(id, name, redirect_uris, client_uri, is_cimd, fetched_at, auth_method) VALUES ($1,$2,$3,$4,true,now(),'none')
         ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, redirect_uris = EXCLUDED.redirect_uris, client_uri = EXCLUDED.client_uri, fetched_at = now()
         RETURNING *`,
        [clientId, doc.name, JSON.stringify(doc.redirect_uris), doc.client_uri],
      );
      c = r.rows[0];
    } else if (!c) return null;
  }
  return c || null;
}

// Token va revoke endpointlarida mijozni tekshirish (public: faqat client_id; confidential: secret ham)
async function authClient(req) {
  let id = req.body.client_id, secret = req.body.client_secret;
  const h = req.headers.authorization || '';
  if (h.startsWith('Basic ')) {
    const [a, b] = Buffer.from(h.slice(6), 'base64').toString().split(':');
    id = decodeURIComponent(a || ''); secret = decodeURIComponent(b || '');
  }
  const c = await getClient(id);
  if (!c) throw new OAuthError('invalid_client', 'Unknown client', 401);
  if (c.secret_hash && (!secret || !safeEq(sha(secret), c.secret_hash))) throw new OAuthError('invalid_client', 'Client authentication failed', 401);
  return c;
}

const resourceOk = (r) => !r || r.replace(/\/$/, '') === resourceUrl();

async function issueTokens(client, grantId, userId, scope) {
  const access = jwt.sign({ scope, client_id: client.id, gid: grantId, typ: 'mcp_at' }, atSecret(), {
    subject: userId, audience: resourceUrl(), issuer: issuer(), expiresIn: ACCESS_TTL, jwtid: rnd(12),
  });
  const refresh = rnd(32);
  await query(`INSERT INTO oauth_refresh_tokens(token_hash, grant_id, expires_at) VALUES ($1, $2, now() + interval '${REFRESH_TTL_DAYS} days')`, [sha(refresh), grantId]);
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh, scope };
}

// ---------------------------------------------------------------- MCP so'rovlari uchun token tekshiruvi
export async function verifyAccessToken(token) {
  let p;
  try { p = jwt.verify(token, atSecret(), { audience: resourceUrl(), issuer: issuer() }); } catch { return null; }
  if (p.typ !== 'mcp_at') return null;
  const { rows } = await query(
    `SELECT g.id, g.scope, u.id AS user_id, u.name, u.email, u.role, u.is_active
     FROM oauth_grants g JOIN users u ON u.id = g.user_id WHERE g.id = $1 AND g.revoked_at IS NULL`,
    [p.gid],
  );
  const g = rows[0];
  if (!g || !g.is_active || g.user_id !== p.sub || !['teacher', 'admin'].includes(g.role)) return null;
  query('UPDATE oauth_grants SET last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval \'5 minutes\')', [g.id]).catch(() => {});
  return { user: { id: g.user_id, name: g.name, email: g.email, role: g.role }, scope: g.scope, clientId: p.client_id };
}

export function challenge(res, error) {
  res.set('WWW-Authenticate', `Bearer resource_metadata="${prmUrl()}", scope="${SCOPE}"${error ? `, error="${error}"` : ''}`);
}

// ---------------------------------------------------------------- marshrutlar
const limiter = (limit) => rateLimit({ windowMs: 15 * 60 * 1000, limit, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'too_many_requests' } });

/** /.well-known/* – domen ildizida (nginx foog.uz/.well-known/oauth-* ni shu serverga yo'naltiradi) */
export const wellKnownRouter = Router();
wellKnownRouter.use(cors());
wellKnownRouter.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/{*rest}'], (_req, res) => res.json(prMetadata()));
wellKnownRouter.get(['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/{*rest}', '/.well-known/openid-configuration', '/.well-known/openid-configuration/{*rest}'], (_req, res) => res.json(asMetadata()));

/** /api/oauth/* – mijozlar (MCP ilovalari) uchun ochiq endpointlar va ruxsat sahifasi API’si */
export const oauthRouter = Router();
const open = cors({ origin: true, methods: ['GET', 'POST', 'OPTIONS'] });
oauthRouter.options(['/register', '/token', '/revoke'], open);

// RFC 7591: dinamik ro'yxatdan o'tish
const registerSchema = z.object({
  client_name: z.string().trim().max(100).optional(),
  redirect_uris: z.array(z.string().max(500)).min(1).max(20),
  token_endpoint_auth_method: z.enum(['none', 'client_secret_post', 'client_secret_basic']).default('none'),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  client_uri: z.string().max(300).optional(),
  scope: z.string().max(200).optional(),
}).passthrough();
oauthRouter.post('/register', open, limiter(30), express.json({ limit: '32kb' }), async (req, res) => {
  const p = registerSchema.safeParse(req.body);
  if (!p.success) return oauthErr(res, new OAuthError('invalid_client_metadata', p.error.issues[0]?.message || 'Invalid metadata'));
  const d = p.data;
  if (!d.redirect_uris.every(validRedirect)) return oauthErr(res, new OAuthError('invalid_redirect_uri', 'redirect_uris must be https, loopback http, or an app scheme'));
  if (d.grant_types && d.grant_types.some((g) => !['authorization_code', 'refresh_token'].includes(g))) return oauthErr(res, new OAuthError('invalid_client_metadata', 'Unsupported grant_types'));
  const id = `qp_${rnd(18)}`;
  const secret = d.token_endpoint_auth_method === 'none' ? null : rnd(32);
  const name = d.client_name || new URL(d.redirect_uris[0]).hostname || 'MCP ilova';
  await query('INSERT INTO oauth_clients(id, name, redirect_uris, secret_hash, auth_method, client_uri) VALUES ($1,$2,$3,$4,$5,$6)',
    [id, name, JSON.stringify(d.redirect_uris), secret && sha(secret), d.token_endpoint_auth_method, d.client_uri || null]);
  res.status(201).set('Cache-Control', 'no-store').json({
    client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    client_name: name, redirect_uris: d.redirect_uris, token_endpoint_auth_method: d.token_endpoint_auth_method,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: SCOPE,
  });
});

// Avtorizatsiya: so'rovni tekshirib, ruxsat sahifasiga yuboradi
oauthRouter.get('/authorize', limiter(120), async (req, res) => {
  const q = req.query;
  const fail = (msg) => res.status(400).type('html').send(`<!doctype html><meta charset="utf-8"><title>QuizPro</title><body style="font-family:system-ui;padding:40px;max-width:560px;margin:auto"><h2>Ulanib bo‘lmadi</h2><p>${msg.replace(/</g, '&lt;')}</p><p><a href="${config.publicBaseUrl}">QuizPro</a></p></body>`);
  const client = await getClient(String(q.client_id || ''));
  if (!client) return fail('Noma’lum ilova (client_id). Ilovada ulanishni qaytadan boshlang.');
  const redirectUri = String(q.redirect_uri || (client.redirect_uris.length === 1 ? client.redirect_uris[0] : ''));
  if (!redirectUri || !redirectAllowed(client, redirectUri)) return fail('Qaytish manzili (redirect_uri) bu ilova uchun ro‘yxatdan o‘tmagan.');
  const back = (error, desc) => {
    const u = new URL(redirectUri);
    u.searchParams.set('error', error); if (desc) u.searchParams.set('error_description', desc);
    if (q.state) u.searchParams.set('state', String(q.state));
    u.searchParams.set('iss', issuer());
    return res.redirect(302, u.href);
  };
  if (q.response_type !== 'code') return back('unsupported_response_type', 'Only response_type=code is supported');
  if (!q.code_challenge || q.code_challenge_method !== 'S256') return back('invalid_request', 'PKCE with S256 is required');
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(String(q.code_challenge))) return back('invalid_request', 'Invalid code_challenge');
  if (!resourceOk(q.resource && String(q.resource))) return back('invalid_target', 'Unknown resource');
  const scopes = String(q.scope || SCOPE).split(/\s+/).filter(Boolean);
  if (scopes.some((s) => s !== SCOPE)) return back('invalid_scope', `Supported scope: ${SCOPE}`);
  const id = rnd(24);
  await query('DELETE FROM oauth_requests WHERE expires_at < now()');
  await query(`INSERT INTO oauth_requests(id, client_id, redirect_uri, state, code_challenge, scope, resource, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7, now() + interval '${REQUEST_TTL_MS / 1000} seconds')`,
    [id, client.id, redirectUri, q.state ? String(q.state).slice(0, 500) : null, String(q.code_challenge), SCOPE, q.resource ? String(q.resource) : null]);
  res.redirect(302, `${config.publicBaseUrl}/oauth/consent?request=${id}`);
});

// Ruxsat sahifasi uchun: so'rov tafsilotlari (o'qituvchi tizimga kirgan bo'lishi kerak)
async function loadRequest(id) {
  const { rows } = await query(
    `SELECT r.*, c.name AS client_name, c.client_uri, c.is_cimd FROM oauth_requests r JOIN oauth_clients c ON c.id = r.client_id WHERE r.id = $1 AND r.expires_at > now()`,
    [String(id).slice(0, 100)],
  );
  if (!rows[0]) throw new HttpError(404, 'Ruxsat so‘rovi topilmadi yoki muddati o‘tgan. Ilovada ulanishni qaytadan boshlang.');
  return rows[0];
}
oauthRouter.get('/request/:id', requireAuth, async (req, res) => {
  const r = await loadRequest(req.params.id);
  res.json({ clientName: r.client_name, clientUri: r.client_uri, verifiedDomain: r.is_cimd ? new URL(r.client_id).hostname : null, redirectHost: new URL(r.redirect_uri).host || r.redirect_uri, scope: r.scope });
});
oauthRouter.post('/request/:id', requireAuth, isTeacher, express.json(), async (req, res) => {
  const approve = req.body?.approve === true;
  const r = await loadRequest(req.params.id);
  await query('DELETE FROM oauth_requests WHERE id = $1', [r.id]);
  const u = new URL(r.redirect_uri);
  if (r.state) u.searchParams.set('state', r.state);
  u.searchParams.set('iss', issuer());
  if (!approve) {
    u.searchParams.set('error', 'access_denied');
    return res.json({ redirect: u.href });
  }
  const code = rnd(32);
  await withTransaction(async (c) => {
    const g = await c.query('INSERT INTO oauth_grants(client_id, user_id, scope) VALUES ($1,$2,$3) RETURNING id', [r.client_id, req.user.id, r.scope]);
    await c.query(`INSERT INTO oauth_codes(code_hash, grant_id, redirect_uri, code_challenge, resource, expires_at) VALUES ($1,$2,$3,$4,$5, now() + interval '${CODE_TTL_MS / 1000} seconds')`,
      [sha(code), g.rows[0].id, r.redirect_uri, r.code_challenge, r.resource]);
  });
  u.searchParams.set('code', code);
  res.json({ redirect: u.href });
});

// Token endpoint
oauthRouter.post('/token', open, limiter(300), express.urlencoded({ extended: false, limit: '16kb' }), express.json({ limit: '16kb' }), async (req, res) => {
  try {
    const b = req.body || {};
    const client = await authClient(req);
    if (!resourceOk(b.resource)) throw new OAuthError('invalid_target', 'Unknown resource');
    if (b.grant_type === 'authorization_code') {
      if (!b.code || !b.code_verifier) throw new OAuthError('invalid_request', 'code and code_verifier are required');
      const tokens = await withTransaction(async (c) => {
        const { rows } = await c.query(
          `SELECT k.*, g.client_id, g.user_id, g.scope, g.revoked_at FROM oauth_codes k JOIN oauth_grants g ON g.id = k.grant_id WHERE k.code_hash = $1 FOR UPDATE OF k`,
          [sha(String(b.code))],
        );
        const k = rows[0];
        if (!k || k.client_id !== client.id) throw new OAuthError('invalid_grant', 'Invalid authorization code');
        if (k.used_at) {
          // Kod qayta ishlatildi – xavfsizlik uchun shu ruxsat bekor qilinadi (RFC 6749 4.1.2)
          throw new OAuthError('invalid_grant', 'Authorization code already used', 400, k.grant_id);
        }
        if (new Date(k.expires_at) < new Date() || k.revoked_at) throw new OAuthError('invalid_grant', 'Authorization code expired');
        if (b.redirect_uri && b.redirect_uri !== k.redirect_uri) throw new OAuthError('invalid_grant', 'redirect_uri mismatch');
        const ch = crypto.createHash('sha256').update(String(b.code_verifier)).digest('base64url');
        if (!safeEq(ch, k.code_challenge)) throw new OAuthError('invalid_grant', 'PKCE verification failed');
        if (b.resource && k.resource && b.resource.replace(/\/$/, '') !== k.resource.replace(/\/$/, '')) throw new OAuthError('invalid_target', 'resource mismatch');
        await c.query('UPDATE oauth_codes SET used_at = now() WHERE code_hash = $1', [k.code_hash]);
        return k;
      });
      return res.set('Cache-Control', 'no-store').json(await issueTokens(client, tokens.grant_id, tokens.user_id, tokens.scope));
    }
    if (b.grant_type === 'refresh_token') {
      if (!b.refresh_token) throw new OAuthError('invalid_request', 'refresh_token is required');
      const t = await withTransaction(async (c) => {
        const { rows } = await c.query(
          `SELECT t.*, g.client_id, g.user_id, g.scope, g.revoked_at FROM oauth_refresh_tokens t JOIN oauth_grants g ON g.id = t.grant_id WHERE t.token_hash = $1 FOR UPDATE OF t`,
          [sha(String(b.refresh_token))],
        );
        const t = rows[0];
        if (!t || t.client_id !== client.id || t.revoked_at || new Date(t.expires_at) < new Date()) throw new OAuthError('invalid_grant', 'Invalid refresh token');
        if (t.used_at) {
          // Eski (almashtirilgan) token qayta ishlatildi – o'g'irlangan bo'lishi mumkin: ruxsat bekor
          throw new OAuthError('invalid_grant', 'Refresh token already used', 400, t.grant_id);
        }
        await c.query('UPDATE oauth_refresh_tokens SET used_at = now() WHERE token_hash = $1', [t.token_hash]);
        return t;
      });
      return res.set('Cache-Control', 'no-store').json(await issueTokens(client, t.grant_id, t.user_id, t.scope));
    }
    throw new OAuthError('unsupported_grant_type', 'Supported: authorization_code, refresh_token');
  } catch (e) {
    if (e instanceof OAuthError) {
      if (e.revokeGrant) await query('UPDATE oauth_grants SET revoked_at = now() WHERE id = $1', [e.revokeGrant]).catch(() => {});
      return oauthErr(res, e);
    }
    console.error('[oauth] token error', e);
    return oauthErr(res, new OAuthError('server_error', 'Internal error', 500));
  }
});

// RFC 7009: tokenni bekor qilish (refresh token – butun ruxsat; access token – ruxsat)
oauthRouter.post('/revoke', open, limiter(60), express.urlencoded({ extended: false, limit: '16kb' }), express.json({ limit: '16kb' }), async (req, res) => {
  try {
    const client = await authClient(req);
    const token = String(req.body?.token || '');
    if (token) {
      const { rows } = await query('SELECT t.grant_id FROM oauth_refresh_tokens t JOIN oauth_grants g ON g.id = t.grant_id WHERE t.token_hash = $1 AND g.client_id = $2', [sha(token), client.id]);
      let gid = rows[0]?.grant_id;
      if (!gid) { try { const p = jwt.verify(token, atSecret(), { audience: resourceUrl() }); if (p.client_id === client.id) gid = p.gid; } catch { /* noma'lum token – 200 */ } }
      if (gid) await query('UPDATE oauth_grants SET revoked_at = now() WHERE id = $1', [gid]);
    }
    res.status(200).end();
  } catch (e) {
    if (e instanceof OAuthError) return oauthErr(res, e);
    return oauthErr(res, new OAuthError('server_error', 'Internal error', 500));
  }
});

// O'qituvchining ulangan ilovalari (Sozlamalar sahifasi)
oauthRouter.get('/grants', requireAuth, isTeacher, async (req, res) => {
  const { rows } = await query(
    `SELECT g.id, g.created_at, g.last_used_at, c.name AS client_name, c.client_uri
     FROM oauth_grants g JOIN oauth_clients c ON c.id = g.client_id
     WHERE g.user_id = $1 AND g.revoked_at IS NULL
       AND (EXISTS (SELECT 1 FROM oauth_refresh_tokens t WHERE t.grant_id = g.id AND t.used_at IS NULL AND t.expires_at > now()) OR g.created_at > now() - interval '1 hour')
     ORDER BY COALESCE(g.last_used_at, g.created_at) DESC`,
    [req.user.id],
  );
  res.json({ grants: rows, mcpUrl: resourceUrl() });
});
oauthRouter.delete('/grants/:id', requireAuth, isTeacher, async (req, res) => {
  if (!z.string().uuid().safeParse(req.params.id).success) throw new HttpError(404, 'Not found');
  await query('UPDATE oauth_grants SET revoked_at = now() WHERE id = $1 AND user_id = $2', [req.params.id, req.user.id]);
  res.status(204).end();
});
