import { cors } from '@/lib/apiauth';
import { readForm, revokeToken } from '@/lib/oauth';

export async function POST(req: Request) {
  const f = await readForm(req);
  if (f.token) await revokeToken(f.token);
  return cors(new Response(null, { status: 200 }));
}
export function OPTIONS() {
  return cors(new Response(null, { status: 204 }));
}
