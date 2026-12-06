import { json, cors } from '@/lib/apiauth';
import { asMetadata } from '@/lib/oauth';

export const dynamic = 'force-dynamic';
export function GET() {
  return json(asMetadata());
}
export function OPTIONS() {
  return cors(new Response(null, { status: 204 }));
}
