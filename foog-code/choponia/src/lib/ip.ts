import { headers } from 'next/headers';

/**
 * Mijoz IP manzili. nginx `X-Real-IP $remote_addr` ni oʻrnatadi — u soxtalashtirilmaydi.
 * X-Forwarded-For dagi birinchi qiymatni mijoz oʻzi yozishi mumkin, shuning uchun oxirgisi olinadi.
 */
export async function clientIp(): Promise<string> {
  const h = await headers();
  const real = h.get('x-real-ip');
  if (real) return real.trim();
  const xff = (h.get('x-forwarded-for') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return xff[xff.length - 1] ?? 'local';
}
