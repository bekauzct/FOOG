import { db } from './db';
import { hashToken } from './crypto';
import { ensureFarm } from './auth';

/** Authorization: Bearer <token> → { user, farm } yoki null. Shaxsiy va OAuth access tokenlari. */
export async function authBearer(req: Request) {
  const h = req.headers.get('authorization') ?? '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (!m) return null;
  const tok = await db.apiToken.findUnique({ where: { tokenHash: hashToken(m[1].trim()) }, include: { user: true } });
  if (!tok || tok.revokedAt || tok.kind === 'oauth_refresh') return null;
  if (tok.expiresAt && tok.expiresAt < new Date()) return null;
  // lastUsedAt ni ko‘pi bilan daqiqada bir marta yangilash
  if (!tok.lastUsedAt || Date.now() - tok.lastUsedAt.getTime() > 60_000) {
    await db.apiToken.update({ where: { id: tok.id }, data: { lastUsedAt: new Date() } });
    if (tok.clientId) {
      await db.apiToken.updateMany({ where: { userId: tok.userId, clientId: tok.clientId, kind: 'oauth_refresh', revokedAt: null }, data: { lastUsedAt: new Date() } });
    }
  }
  const farm = await ensureFarm(tok.userId);
  return { user: tok.user, farm };
}

export function cors(res: Response): Response {
  res.headers.set('Access-Control-Allow-Origin', '*');
  res.headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID');
  res.headers.set('Access-Control-Expose-Headers', 'Mcp-Session-Id, WWW-Authenticate');
  return res;
}

export function json(data: unknown, init?: ResponseInit) {
  return cors(Response.json(data, init));
}
