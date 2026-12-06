'use server';
import { z } from 'zod';
import { clientIp } from '@/lib/ip';
import { db } from '@/lib/db';
import { normalizePhone } from '@/lib/phone';
import { rateLimit } from '@/lib/ratelimit';
import { sendTelegram } from '@/lib/telegram';
import regions from '@/data/regions.json';

const schema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z.string().transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'phone' });
    return p ?? '';
  }),
  region: z.string().refine((r) => r === 'other' || regions.some((x) => x.id === r)),
  count: z.union([z.literal(''), z.coerce.number().int().min(1).max(1_000_000)]).optional(),
  msg: z.string().trim().max(1000).optional(),
  website: z.string().max(0).optional(), // honeypot
  locale: z.enum(['uz', 'ru', 'en']),
});

export type LeadState = { ok: boolean; errors?: Partial<Record<'name' | 'phone' | 'region', true>>; error?: 'rate' | 'fail' } | null;

export async function submitLead(_prev: LeadState, fd: FormData): Promise<LeadState> {
  const raw = Object.fromEntries(fd.entries());
  // Honeypot toʻldirilgan boʻlsa — bot. Jim muvaffaqiyat qaytaramiz.
  if (typeof raw.website === 'string' && raw.website.length > 0) return { ok: true };

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const errors: NonNullable<LeadState>['errors'] = {};
    for (const i of parsed.error.issues) {
      const k = i.path[0];
      if (k === 'name' || k === 'phone' || k === 'region') errors[k] = true;
    }
    return { ok: false, errors };
  }

  const ip = await clientIp();
  const rl = await rateLimit(`lead:${ip}`, 3, 60_000);
  if (!rl.ok) return { ok: false, error: 'rate' };

  const d = parsed.data;
  const region = d.region === 'other' ? 'Boshqa davlat' : regions.find((r) => r.id === d.region)!.uz;
  const count = typeof d.count === 'number' ? d.count : null;
  try {
    await db.lead.create({
      data: { name: d.name, phone: d.phone, region, sheepCount: count, message: d.msg || null, locale: d.locale, ip },
    });
  } catch (e) {
    console.error('[lead]', e);
    return { ok: false, error: 'fail' };
  }
  const text = [
    '🐑 Yangi ariza — Choʻpon AI',
    '',
    'Ism: ' + d.name,
    'Telefon: ' + d.phone,
    'Viloyat: ' + region,
    'Qoʻylar soni: ' + (count ?? '—'),
    'Izoh: ' + (d.msg || '—'),
    'Til: ' + d.locale,
  ].join('\n');
  await sendTelegram(text);
  return { ok: true };
}
