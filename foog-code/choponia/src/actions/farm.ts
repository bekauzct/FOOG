'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getUserAndFarm } from '@/lib/auth';
import * as farm from '@/lib/farm';
import { hashToken, randomToken } from '@/lib/crypto';
import regions from '@/data/regions.json';

type R = { ok: true } | { ok: false; error: string };

async function ctx() {
  const c = await getUserAndFarm();
  if (!c) throw new Error('unauthorized');
  return c;
}

function done(): R {
  revalidatePath('/[locale]/kabinet', 'layout');
  return { ok: true };
}

export async function addExpenseAction(input: unknown): Promise<R> {
  const { farm: f } = await ctx();
  const p = farm.expenseInput.safeParse(input);
  if (!p.success) return { ok: false, error: 'invalid' };
  try {
    await farm.addExpense(f.id, p.data);
  } catch {
    return { ok: false, error: 'invalid' };
  }
  return done();
}

export async function deleteExpenseAction(id: string): Promise<R> {
  const { farm: f } = await ctx();
  if (!(await farm.deleteExpense(f.id, String(id)))) return { ok: false, error: 'notfound' };
  return done();
}

export async function addSheepAction(input: unknown): Promise<R> {
  const { farm: f } = await ctx();
  const p = farm.sheepInput.safeParse(input);
  if (!p.success) return { ok: false, error: 'invalid' };
  try {
    await farm.addSheep(f.id, p.data);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { ok: false, error: 'tag' };
    throw e;
  }
  return done();
}

export async function updateSheepAction(id: string, input: unknown): Promise<R> {
  const { farm: f } = await ctx();
  const p = farm.sheepInput.partial().safeParse(input);
  if (!p.success) return { ok: false, error: 'invalid' };
  try {
    if (!(await farm.updateSheep(f.id, String(id), p.data))) return { ok: false, error: 'notfound' };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { ok: false, error: 'tag' };
    throw e;
  }
  return done();
}

export async function deleteSheepAction(id: string): Promise<R> {
  const { farm: f } = await ctx();
  if (!(await farm.deleteSheep(f.id, String(id)))) return { ok: false, error: 'notfound' };
  return done();
}

export async function loadSampleAction(): Promise<R> {
  const { farm: f } = await ctx();
  const n = await db.sheep.count({ where: { farmId: f.id } });
  const m = await db.expense.count({ where: { farmId: f.id } });
  if (n + m > 0) return { ok: false, error: 'notempty' };
  await farm.loadSample(f.id);
  return done();
}

const profileSchema = z.object({
  name: z.string().trim().min(2).max(60),
  farmName: z.string().trim().min(2).max(80),
  region: z.string().refine((r) => r === '' || regions.some((x) => x.id === r)),
  locale: z.enum(['uz', 'ru', 'en']),
});

export async function saveProfileAction(input: unknown): Promise<R> {
  const { user, farm: f } = await ctx();
  const p = profileSchema.safeParse(input);
  if (!p.success) return { ok: false, error: String(p.error.issues[0]?.path[0] ?? 'invalid') };
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { name: p.data.name, locale: p.data.locale } }),
    db.farm.update({ where: { id: f.id }, data: { name: p.data.farmName, region: p.data.region } }),
  ]);
  return done();
}

export async function createTokenAction(name: string): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const { user } = await ctx();
  const n = String(name ?? '').trim().slice(0, 60) || 'MCP';
  const count = await db.apiToken.count({ where: { userId: user.id, kind: 'personal', revokedAt: null } });
  if (count >= 20) return { ok: false, error: 'limit' };
  const token = 'chp_' + randomToken(24);
  await db.apiToken.create({ data: { userId: user.id, name: n, prefix: token.slice(0, 10), tokenHash: hashToken(token) } });
  revalidatePath('/[locale]/kabinet/sozlamalar', 'page');
  return { ok: true, token };
}

export async function revokeTokenAction(id: string): Promise<R> {
  const { user } = await ctx();
  const t = await db.apiToken.findFirst({ where: { id: String(id), userId: user.id } });
  if (!t) return { ok: false, error: 'notfound' };
  // OAuth ulanishini bekor qilishda shu mijozning barcha tokenlari bekor qilinadi
  if (t.clientId) {
    await db.apiToken.updateMany({ where: { userId: user.id, clientId: t.clientId, revokedAt: null }, data: { revokedAt: new Date() } });
  } else {
    await db.apiToken.update({ where: { id: t.id }, data: { revokedAt: new Date() } });
  }
  revalidatePath('/[locale]/kabinet/sozlamalar', 'page');
  return { ok: true };
}

export async function setLeadStatusAction(id: string, status: string): Promise<R> {
  const { user } = await ctx();
  if (user.role !== 'ADMIN') return { ok: false, error: 'forbidden' };
  if (!['NEW', 'CALLED', 'DONE'].includes(status)) return { ok: false, error: 'invalid' };
  await db.lead.update({ where: { id: String(id) }, data: { status } });
  revalidatePath('/[locale]/kabinet/arizalar', 'page');
  return { ok: true };
}
