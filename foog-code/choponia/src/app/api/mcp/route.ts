import { authBearer, cors, json } from '@/lib/apiauth';
import { handleRpc } from '@/lib/mcp';
import { siteUrl } from '@/lib/site';

export const dynamic = 'force-dynamic';

function unauthorized() {
  const res = json(
    { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Unauthorized: Bearer token kerak (kabinet → Sozlamalar → AI yordamchi)' } },
    { status: 401 },
  );
  res.headers.set('WWW-Authenticate', `Bearer resource_metadata="${siteUrl()}/.well-known/oauth-protected-resource", scope="farm"`);
  return res;
}

export async function POST(req: Request) {
  const ctx = await authBearer(req);
  if (!ctx) return unauthorized();

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 });
  }

  const c = { user: ctx.user, farm: ctx.farm };
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleRpc(m, c)))).filter(Boolean);
    return out.length ? json(out) : cors(new Response(null, { status: 202 }));
  }
  const out = await handleRpc(body as Parameters<typeof handleRpc>[0], c);
  return out ? json(out) : cors(new Response(null, { status: 202 }));
}

// Holatsiz server: SSE oqimi va sessiya yoʻq
export async function GET() {
  return cors(new Response('Method Not Allowed', { status: 405, headers: { Allow: 'POST, OPTIONS' } }));
}
export async function DELETE() {
  return cors(new Response(null, { status: 405 }));
}
export async function OPTIONS() {
  return cors(new Response(null, { status: 204 }));
}
