// Namuna ferma: data/seed.json (Bahodir, +998901234567, 3 qoʻy + 9 xarajat). Qayta ishga tushirsa takrorlanmaydi.
import { PrismaClient } from '@prisma/client';
import sample from '../src/data/seed.json';

const db = new PrismaClient();

async function main() {
  const o = sample.farm.owner;
  const user = await db.user.upsert({ where: { phone: o.phone }, update: {}, create: { phone: o.phone, name: o.name, locale: 'uz' } });
  let farm = await db.farm.findFirst({ where: { ownerId: user.id } });
  if (!farm) farm = await db.farm.create({ data: { ownerId: user.id, name: sample.farm.name, region: 'samarkand' } });

  const has = await db.sheep.count({ where: { farmId: farm.id } });
  if (has > 0) {
    console.log('Seed: namuna ferma allaqachon bor — oʻtkazib yuborildi');
    return;
  }
  const asOf = new Date(sample.asOf + 'T09:00:00Z');
  for (const s of sample.sheep) {
    await db.sheep.create({ data: { farmId: farm.id, name: s.name, ageLabel: s.ageLabel, purchasePrice: s.purchasePrice, purchasedAt: asOf } });
  }
  for (const e of sample.expenses) {
    await db.expense.create({
      data: {
        farmId: farm.id,
        category: e.category as 'FEED' | 'MED',
        name: e.name,
        amount: e.amount,
        quantity: 'quantity' in e ? (e.quantity as number) : null,
        unit: 'unit' in e ? (e.unit as string) : null,
        date: asOf,
      },
    });
  }
  console.log(`Seed: ${sample.sheep.length} qoʻy, ${sample.expenses.length} xarajat qoʻshildi (${o.phone})`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
