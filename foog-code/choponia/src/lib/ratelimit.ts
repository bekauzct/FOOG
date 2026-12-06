import { db } from './db';

/**
 * Sirpanuvchi oyna: `windowMs` ichida `key` bo‘yicha `limit` tadan ko‘p urinish bo‘lsa false.
 * Ruxsat berilsa urinish yoziladi. Natijada keyingi urinishgacha qolgan vaqt ham qaytadi.
 */
export async function rateLimit(key: string, limit: number, windowMs: number) {
  const since = new Date(Date.now() - windowMs);
  const hits = await db.rateHit.findMany({
    where: { key, createdAt: { gte: since } },
    orderBy: { createdAt: 'asc' },
    select: { createdAt: true },
  });
  if (hits.length >= limit) {
    const retryMs = hits[0].createdAt.getTime() + windowMs - Date.now();
    return { ok: false as const, retryMs: Math.max(retryMs, 1000) };
  }
  await db.rateHit.create({ data: { key } });
  // eski yozuvlarni vaqti-vaqti bilan tozalash
  if (Math.random() < 0.02) {
    await db.rateHit.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 24 * 3600_000) } } });
  }
  return { ok: true as const, retryMs: 0 };
}
