// OAuth 2.1 (PKCE S256, dinamik mijoz roʻyxatdan oʻtkazish) — MCP mijozlari (Claude.ai va b.) uchun.
import { db } from './db';
import { hashToken, pkceS256, randomToken, safeEqual } from './crypto';
import { siteUrl } from './site';

export const ACCESS_TTL_S = 3600;
const REFRESH_TTL_MS = 90 * 86400_000;
const CODE_TTL_MS = 10 * 60_000;

export function asMetadata() {
  const base = siteUrl();
  return {
    issuer: base,
    authorization_endpoint: `${base}/oauth/authorize`,
    token_endpoint: `${base}/api/oauth/token`,
    registration_endpoint: `${base}/api/oauth/register`,
    revocation_endpoint: `${base}/api/oauth/revoke`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['farm'],
    service_documentation: `${base}/uz/kabinet/sozlamalar#mcp`,
  };
}

export function prMetadata() {
  const base = siteUrl();
  return {
    resource: `${base}/mcp`,
    authorization_servers: [base],
    scopes_supported: ['farm'],
    bearer_methods_supported: ['header'],
    resource_name: 'Choʻpon AI',
    resource_documentation: `${base}/uz/kabinet/sozlamalar#mcp`,
  };
}

export function validRedirectUri(u: string): boolean {
  try {
    const url = new URL(u);
    if (url.hash) return false;
    if (url.protocol === 'https:') return true;
    if (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return true;
    // ilovalar uchun maxsus sxemalar (cursor://, vscode:// …), lekin javascript:/data: emas
    return /^[a-z][a-z0-9+.-]*:$/.test(url.protocol) && !['javascript:', 'data:', 'file:', 'http:', 'vbscript:'].includes(url.protocol);
  } catch {
    return false;
  }
}

export async function registerClient(input: { client_name?: unknown; redirect_uris?: unknown }) {
  const uris = Array.isArray(input.redirect_uris) ? input.redirect_uris.filter((x): x is string => typeof x === 'string') : [];
  if (!uris.length || uris.length > 10 || !uris.every(validRedirectUri)) return null;
  const name = typeof input.client_name === 'string' && input.client_name.trim() ? input.client_name.trim().slice(0, 80) : 'MCP mijoz';
  const client = await db.oAuthClient.create({ data: { id: 'chc_' + randomToken(16), name, redirectUris: JSON.stringify(uris) } });
  return { client, uris };
}

export interface AuthorizeParams {
  response_type: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: string;
  state?: string;
  scope?: string;
  resource?: string;
}

/** Soʻrovni tekshiradi. Xato boʻlsa — sababi (redirect qilib boʻlmaydigan xato). */
export async function checkAuthorize(p: Partial<AuthorizeParams>) {
  if (!p.client_id) return { error: 'client_id yoʻq' } as const;
  const client = await db.oAuthClient.findUnique({ where: { id: p.client_id } });
  if (!client) return { error: 'nomaʼlum client_id' } as const;
  const uris: string[] = JSON.parse(client.redirectUris);
  if (!p.redirect_uri || !uris.includes(p.redirect_uri)) return { error: 'redirect_uri roʻyxatdan oʻtmagan' } as const;
  if (p.response_type !== 'code') return { error: 'response_type=code boʻlishi kerak', client, redirect: true } as const;
  if (!p.code_challenge || p.code_challenge_method !== 'S256') return { error: 'PKCE (S256) majburiy', client, redirect: true } as const;
  return { client } as const;
}

export function redirectWith(uri: string, params: Record<string, string | undefined>) {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  return u.toString();
}

export async function issueCode(userId: string, p: AuthorizeParams) {
  const code = randomToken(32);
  await db.oAuthCode.create({
    data: {
      codeHash: hashToken(code),
      clientId: p.client_id,
      userId,
      redirectUri: p.redirect_uri,
      codeChallenge: p.code_challenge,
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    },
  });
  return code;
}

async function issueTokens(userId: string, clientId: string, clientName: string) {
  const access = 'cha_' + randomToken(32);
  const refresh = 'chr_' + randomToken(32);
  await db.apiToken.createMany({
    data: [
      { userId, kind: 'oauth_access', name: clientName, prefix: access.slice(0, 10), tokenHash: hashToken(access), clientId, expiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000) },
      { userId, kind: 'oauth_refresh', name: clientName, prefix: refresh.slice(0, 10), tokenHash: hashToken(refresh), clientId, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) },
    ],
  });
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: 'farm' };
}

type TokenErr = { error: string; error_description?: string };

export async function exchangeToken(f: Record<string, string>): Promise<{ ok: true; body: object } | { ok: false; body: TokenErr }> {
  if (f.grant_type === 'authorization_code') {
    if (!f.code || !f.code_verifier || !f.client_id) return { ok: false, body: { error: 'invalid_request' } };
    const row = await db.oAuthCode.findUnique({ where: { codeHash: hashToken(f.code) } });
    if (!row || row.usedAt || row.expiresAt < new Date() || row.clientId !== f.client_id) return { ok: false, body: { error: 'invalid_grant' } };
    if (f.redirect_uri && f.redirect_uri !== row.redirectUri) return { ok: false, body: { error: 'invalid_grant', error_description: 'redirect_uri mos emas' } };
    if (!safeEqual(pkceS256(f.code_verifier), row.codeChallenge)) return { ok: false, body: { error: 'invalid_grant', error_description: 'PKCE mos emas' } };
    // bir martalik: shartli yangilash bilan poyga holatidan himoya
    const upd = await db.oAuthCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
    if (upd.count !== 1) return { ok: false, body: { error: 'invalid_grant' } };
    const client = await db.oAuthClient.findUnique({ where: { id: row.clientId } });
    return { ok: true, body: await issueTokens(row.userId, row.clientId, client?.name ?? 'MCP') };
  }
  if (f.grant_type === 'refresh_token') {
    if (!f.refresh_token) return { ok: false, body: { error: 'invalid_request' } };
    const tok = await db.apiToken.findUnique({ where: { tokenHash: hashToken(f.refresh_token) } });
    if (!tok || tok.kind !== 'oauth_refresh' || tok.revokedAt || (tok.expiresAt && tok.expiresAt < new Date())) return { ok: false, body: { error: 'invalid_grant' } };
    if (f.client_id && f.client_id !== tok.clientId) return { ok: false, body: { error: 'invalid_grant' } };
    // rotatsiya: eski refresh bekor qilinadi
    await db.apiToken.update({ where: { id: tok.id }, data: { revokedAt: new Date() } });
    return { ok: true, body: await issueTokens(tok.userId, tok.clientId!, tok.name) };
  }
  return { ok: false, body: { error: 'unsupported_grant_type' } };
}

export async function revokeToken(token: string) {
  await db.apiToken.updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function readForm(req: Request): Promise<Record<string, string>> {
  const ct = req.headers.get('content-type') ?? '';
  if (ct.includes('application/json')) {
    const j = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, String(v)]));
  }
  const text = await req.text();
  return Object.fromEntries(new URLSearchParams(text));
}
