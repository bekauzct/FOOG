import { json, cors } from '@/lib/apiauth';
import { exchangeToken, readForm } from '@/lib/oauth';

export async function POST(req: Request) {
  const f = await readForm(req);
  const r = await exchangeToken(f);
  const res = json(r.body, { status: r.ok ? 200 : 400 });
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
export function OPTIONS() {
  return cors(new Response(null, { status: 204 }));
}
