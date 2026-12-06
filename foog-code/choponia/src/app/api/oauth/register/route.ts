import { json, cors } from '@/lib/apiauth';
import { registerClient } from '@/lib/oauth';
import { rateLimit } from '@/lib/ratelimit';
import { clientIp } from '@/lib/ip';

export async function POST(req: Request) {
  if (!(await rateLimit(`oauth-reg:${await clientIp()}`, 20, 3600_000)).ok) return json({ error: 'slow_down' }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const r = await registerClient(body);
  if (!r) return json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris: https yoki localhost boʻlishi kerak' }, { status: 400 });
  return json(
    {
      client_id: r.client.id,
      client_id_issued_at: Math.floor(r.client.createdAt.getTime() / 1000),
      client_name: r.client.name,
      redirect_uris: r.uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: 'farm',
    },
    { status: 201 },
  );
}
export function OPTIONS() {
  return cors(new Response(null, { status: 204 }));
}
