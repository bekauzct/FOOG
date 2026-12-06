import { getUserAndFarm } from '@/lib/auth';
import { authBearer } from '@/lib/apiauth';
import { farmSummary } from '@/lib/farm';
import { fmtDate, parsePeriod, type Category } from '@/lib/calc';

export const dynamic = 'force-dynamic';

const CAT: Record<Category, string> = { BUY: 'Qoʻy sotib olish', FEED: 'Yem-xashak', MED: 'Dori va qoʻshimcha', VET: 'Veterinar', TRANSPORT: 'Transport', OTHER: 'Boshqa' };
const esc = (v: unknown) => {
  const s = v == null ? '' : String(v);
  // Excel formulasi sifatida bajarilmasligi uchun (= + - @ bilan boshlansa)
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Xarajatlarni CSV (Excel uchun ; ajratgich, UTF-8 BOM) koʻrinishida yuklab berish */
export async function GET(req: Request) {
  const ctx = (await getUserAndFarm()) ?? (await authBearer(req));
  if (!ctx) return new Response('Unauthorized', { status: 401 });
  const p = new URL(req.url).searchParams.get('p');
  const { periodSheep, periodExpenses, sheep, totals } = await farmSummary(ctx.farm.id, parsePeriod(p));

  const rows: unknown[][] = [['Sana', 'Toifa', 'Nomi', 'Miqdor', 'Birlik', 'Kimga', 'Summa (soʻm)']];
  for (const s of periodSheep) rows.push([fmtDate(s.purchasedAt ?? s.createdAt), CAT.BUY, s.name, '', '', s.name, s.purchasePrice]);
  for (const e of periodExpenses)
    rows.push([fmtDate(e.date), CAT[e.category as Category], e.name, e.quantity ?? '', e.unit ?? '', e.sheepId ? sheep.find((s) => s.id === e.sheepId)?.name ?? '' : 'Butun suruv', e.amount]);
  rows.push([], ['', '', 'JAMI', '', '', '', totals.total], ['', '', '1 ta qoʻyga', '', '', '', totals.perSheep]);

  const csv = '﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n');
  const name = `chopon-xarajatlar-${p ?? 'hammasi'}.csv`;
  return new Response(csv, {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' },
  });
}
