import { json, cors } from '@/lib/apiauth';
import { prMetadata } from '@/lib/oauth';

export const dynamic = 'force-dynamic';
export function GET() {
  return json(prMetadata());
}
export function OPTIONS() {
  return cors(new Response(null, { status: 204 }));
}
