'use server';
import { z } from 'zod';
import { clientIp } from '@/lib/ip';
import { db } from '@/lib/db';
import { normalizePhone } from '@/lib/phone';
import { rateLimit } from '@/lib/ratelimit';
import { hashToken, randomCode, safeEqual } from '@/lib/crypto';
import { smsProvider, isDemoCode } from '@/lib/sms';
import { createSession, destroySession, upsertUserByPhone, getUser } from '@/lib/auth';

const CODE_TTL_MS = 5 * 60_000;
const MAX_ATTEMPTS = 5;

export type RequestCodeResult =
  | { ok: true; phone: string; demoCode?: string; resendIn: number }
  | { ok: false; error: 'phone' | 'rate' | 'sms'; retryMin?: number };


export async function requestCode(rawPhone: string, locale: string): Promise<RequestCodeResult> {
  const phone = normalizePhone(String(rawPhone ?? ''));
  if (!phone) return { ok: false, error: 'phone' };

  const ip = await clientIp();
  for (const [key, limit, win] of [
    [`otp:phone:${phone}`, 1, 60_000],
    [`otp:phone-h:${phone}`, 5, 3600_000],
    [`otp:ip:${ip}`, 20, 3600_000],
  ] as const) {
    const r = await rateLimit(key, limit, win);
    if (!r.ok) return { ok: false, error: 'rate', retryMin: Math.ceil(r.retryMs / 60_000) };
  }

  const code = randomCode();
  await db.otpCode.create({ data: { phone, codeHash: hashToken(`${phone}:${code}`), expiresAt: new Date(Date.now() + CODE_TTL_MS) } });

  const text =
    locale === 'ru'
      ? `Код для входа в Chopon AI: ${code}. Никому не сообщайте.`
      : locale === 'en'
        ? `Chopon AI sign-in code: ${code}. Do not share it.`
        : `Chopon AI ga kirish kodi: ${code}. Uni hech kimga aytmang.`;
  try {
    await smsProvider().send(phone, text);
  } catch (e) {
    console.error('[sms]', e);
    if (!isDemoCode(phone)) return { ok: false, error: 'sms' };
  }
  return { ok: true, phone, resendIn: 60, ...(isDemoCode(phone) ? { demoCode: code } : {}) };
}

const verifySchema = z.object({ phone: z.string(), code: z.string().regex(/^\d{6}$/), locale: z.enum(['uz', 'ru', 'en']) });

export type VerifyResult = { ok: true; next: string } | { ok: false; error: 'code' | 'wrong' | 'expired' | 'rate'; left?: number };

export async function verifyCode(input: { phone: string; code: string; locale: string; next?: string }): Promise<VerifyResult> {
  const p = verifySchema.safeParse(input);
  if (!p.success) return { ok: false, error: 'code' };
  const phone = normalizePhone(p.data.phone);
  if (!phone) return { ok: false, error: 'code' };

  const rl = await rateLimit(`verify:${await clientIp()}`, 30, 3600_000);
  if (!rl.ok) return { ok: false, error: 'rate' };

  const otp = await db.otpCode.findFirst({ where: { phone, usedAt: null }, orderBy: { createdAt: 'desc' } });
  if (!otp || otp.expiresAt < new Date() || otp.attempts >= MAX_ATTEMPTS) return { ok: false, error: 'expired' };

  if (!safeEqual(otp.codeHash, hashToken(`${phone}:${p.data.code}`))) {
    const upd = await db.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    const left = MAX_ATTEMPTS - upd.attempts;
    return left > 0 ? { ok: false, error: 'wrong', left } : { ok: false, error: 'expired' };
  }

  await db.otpCode.update({ where: { id: otp.id }, data: { usedAt: new Date() } });
  const user = await upsertUserByPhone(phone, p.data.locale);
  await createSession(user.id);

  // Faqat ichki yoʻlga qaytarish (open redirect yoʻq)
  const n = input.next;
  const next = n && n.startsWith('/') && !n.startsWith('//') && !n.includes('\\') && n.length < 2000 ? n : `/${p.data.locale}/kabinet`;
  return { ok: true, next };
}

export async function logout() {
  await destroySession();
}

export async function logoutAll() {
  const user = await getUser();
  if (user) await db.session.deleteMany({ where: { userId: user.id } });
  await destroySession();
}
