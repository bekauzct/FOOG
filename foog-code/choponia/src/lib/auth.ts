import 'server-only';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { db } from './db';
import { hashToken, randomToken } from './crypto';
import { BASE_PATH } from './site';
import { isAdminPhone } from './sms';

export const SESSION_COOKIE = 'chp_session';
const SESSION_DAYS = 30;

export async function createSession(userId: string) {
  const token = randomToken();
  const ua = (await headers()).get('user-agent')?.slice(0, 200) ?? null;
  await db.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      userAgent: ua,
      expiresAt: new Date(Date.now() + SESSION_DAYS * 86400_000),
    },
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && (process.env.SITE_URL ?? '').startsWith('https'),
    path: BASE_PATH || '/',
    maxAge: SESSION_DAYS * 86400,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  jar.set(SESSION_COOKIE, '', { path: BASE_PATH || '/', maxAge: 0 });
}

/** Joriy foydalanuvchi (yoki null). Bir soʻrov ichida keshlanadi. */
export const getUser = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const s = await db.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { user: true },
  });
  if (!s || s.expiresAt < new Date()) return null;
  return s.user;
});

/** Foydalanuvchi + uning fermasi. Ferma boʻlmasa yaratiladi (har foydalanuvchida bitta ferma). */
export async function ensureFarm(userId: string) {
  const farm = await db.farm.findFirst({ where: { ownerId: userId }, orderBy: { createdAt: 'asc' } });
  if (farm) return farm;
  return db.farm.create({ data: { ownerId: userId, name: 'Mening fermam', region: '' } });
}

export const getUserAndFarm = cache(async () => {
  const user = await getUser();
  if (!user) return null;
  const farm = await ensureFarm(user.id);
  return { user, farm };
});

/** Telefon orqali foydalanuvchini topish yoki yaratish; admin roli env dan. */
export async function upsertUserByPhone(phone: string, locale: string) {
  const role = isAdminPhone(phone) ? 'ADMIN' : undefined;
  const user = await db.user.upsert({
    where: { phone },
    update: role ? { role } : {},
    create: { phone, locale, role: role ?? 'FARMER' },
  });
  await ensureFarm(user.id);
  return user;
}
