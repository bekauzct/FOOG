// Ferma maʼlumotlari ustidagi amallar. Server Actions, MCP va API shu funksiyalarni ishlatadi —
// har biri farmId bilan cheklangan, shuning uchun foydalanuvchi faqat oʻz fermasini koʻradi.
import { z } from 'zod';
import { db } from './db';
import { CATEGORIES, SHEEP_STATUSES, computeTotals, inPeriod, type Period, type Category } from './calc';
import sample from '@/data/seed.json';

export const expenseInput = z.object({
  category: z.enum(CATEGORIES),
  name: z.string().trim().min(1).max(120),
  amount: z.coerce.number().int().positive().max(100_000_000_000),
  quantity: z.coerce.number().positive().max(1_000_000).optional().nullable(),
  unit: z.string().trim().max(20).optional().nullable(),
  date: z.coerce.date().optional(),
  sheepId: z.string().max(40).optional().nullable(),
  note: z.string().trim().max(500).optional().nullable(),
});
export type ExpenseInput = z.infer<typeof expenseInput>;

export const sheepInput = z.object({
  name: z.string().trim().min(1).max(60),
  tagId: z.string().trim().max(40).optional().nullable(),
  ageLabel: z.string().trim().max(40).optional().nullable(),
  birthDate: z.coerce.date().optional().nullable(),
  purchasePrice: z.coerce.number().int().min(0).max(1_000_000_000).default(0),
  purchasedAt: z.coerce.date().optional().nullable(),
  status: z.enum(SHEEP_STATUSES).default('ACTIVE'),
  note: z.string().trim().max(500).optional().nullable(),
});
export type SheepInput = z.infer<typeof sheepInput>;

export async function loadFarmData(farmId: string) {
  const [sheep, expenses] = await Promise.all([
    db.sheep.findMany({ where: { farmId }, orderBy: [{ createdAt: 'asc' }] }),
    db.expense.findMany({ where: { farmId }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] }),
  ]);
  return { sheep, expenses };
}

export async function farmSummary(farmId: string, period: Period = { kind: 'all' }) {
  const { sheep, expenses } = await loadFarmData(farmId);
  const inP = (s: (typeof sheep)[number]) => inPeriod(s.purchasedAt ?? s.createdAt, period);
  const ps = sheep.filter(inP);
  const pe = expenses.filter((e) => inPeriod(e.date, period));
  // Faol qoʻylar soni davrdan qatʼi nazar joriy suruv boʻyicha; davrdan tashqarida
  // sotib olingan qoʻyning narxi shu davr BUY summasiga qoʻshilmaydi.
  const totals = computeTotals(
    sheep.map((s) => ({ id: s.id, purchasePrice: inP(s) ? s.purchasePrice : 0, status: s.status })),
    pe.map((e) => ({ category: e.category as Category, amount: e.amount, sheepId: e.sheepId })),
  );
  return { sheep, expenses, periodSheep: ps, periodExpenses: pe, totals };
}

export async function addExpense(farmId: string, input: ExpenseInput) {
  if (input.category === 'BUY') throw new Error('BUY: qoʻyni addSheep orqali qoʻshing');
  if (input.sheepId) {
    const s = await db.sheep.findFirst({ where: { id: input.sheepId, farmId } });
    if (!s) throw new Error('Qoʻy topilmadi');
  }
  return db.expense.create({
    data: {
      farmId,
      category: input.category,
      name: input.name,
      amount: input.amount,
      quantity: input.quantity ?? null,
      unit: input.unit || null,
      date: input.date ?? new Date(),
      sheepId: input.sheepId || null,
      note: input.note || null,
    },
  });
}

export async function deleteExpense(farmId: string, id: string) {
  const r = await db.expense.deleteMany({ where: { id, farmId } });
  return r.count > 0;
}

export async function addSheep(farmId: string, input: SheepInput) {
  return db.sheep.create({
    data: {
      farmId,
      name: input.name,
      tagId: input.tagId || null,
      ageLabel: input.ageLabel || null,
      birthDate: input.birthDate ?? null,
      purchasePrice: input.purchasePrice ?? 0,
      purchasedAt: input.purchasedAt ?? new Date(),
      status: input.status ?? 'ACTIVE',
      note: input.note || null,
    },
  });
}

export async function updateSheep(farmId: string, id: string, input: Partial<SheepInput>) {
  const s = await db.sheep.findFirst({ where: { id, farmId } });
  if (!s) return null;
  return db.sheep.update({
    where: { id },
    data: {
      ...(input.name !== undefined && { name: input.name }),
      ...(input.tagId !== undefined && { tagId: input.tagId || null }),
      ...(input.ageLabel !== undefined && { ageLabel: input.ageLabel || null }),
      ...(input.birthDate !== undefined && { birthDate: input.birthDate }),
      ...(input.purchasePrice !== undefined && { purchasePrice: input.purchasePrice }),
      ...(input.purchasedAt !== undefined && { purchasedAt: input.purchasedAt }),
      ...(input.status !== undefined && { status: input.status }),
      ...(input.note !== undefined && { note: input.note || null }),
    },
  });
}

/** Qoʻyni va unga bogʻlangan xarajatlarni oʻchiradi */
export async function deleteSheep(farmId: string, id: string) {
  const s = await db.sheep.findFirst({ where: { id, farmId } });
  if (!s) return false;
  await db.$transaction([db.expense.deleteMany({ where: { sheepId: id, farmId } }), db.sheep.delete({ where: { id } })]);
  return true;
}

/** Namuna maʼlumot (data/seed.json) — boʻsh fermaga yuklash uchun */
export async function loadSample(farmId: string) {
  const asOf = new Date(sample.asOf + 'T09:00:00Z');
  await db.$transaction([
    ...sample.sheep.map((s) =>
      db.sheep.create({
        data: { farmId, name: s.name, ageLabel: s.ageLabel, purchasePrice: s.purchasePrice, purchasedAt: asOf },
      }),
    ),
    ...sample.expenses.map((e) =>
      db.expense.create({
        data: {
          farmId,
          category: e.category as Category,
          name: e.name,
          amount: e.amount,
          quantity: 'quantity' in e ? (e.quantity as number) : null,
          unit: 'unit' in e ? (e.unit as string) : null,
          date: asOf,
        },
      }),
    ),
  ]);
}
