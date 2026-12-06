// Xarajatlar hisob-kitobi — sof funksiyalar (server, client va MCP birdek ishlatadi).
// Qoidalar: CLAUDE.md → "Xarajatlar — hisob-kitob qoidalari".

export const CATEGORIES = ['BUY', 'FEED', 'MED', 'VET', 'TRANSPORT', 'OTHER'] as const;
export type Category = (typeof CATEGORIES)[number];
export const SHEEP_STATUSES = ['ACTIVE', 'SOLD', 'DEAD', 'LOST'] as const;
export type SheepStatusT = (typeof SHEEP_STATUSES)[number];

export const CATEGORY_COLORS: Record<Category, { color: string; fg: string }> = {
  BUY: { color: '#B8793A', fg: '#16201B' },
  FEED: { color: '#D9F24A', fg: '#16201B' },
  MED: { color: '#3F7EA6', fg: '#FFFFFF' },
  VET: { color: '#8FC9A3', fg: '#16201B' },
  TRANSPORT: { color: '#E9E2D1', fg: '#16201B' },
  OTHER: { color: '#9AA39E', fg: '#16201B' },
};

export interface CalcSheep {
  id: string;
  purchasePrice: number;
  status: SheepStatusT;
}
export interface CalcExpense {
  category: Category;
  amount: number;
  sheepId: string | null;
}

export interface Totals {
  sums: Record<Category, number>;
  total: number;
  activeCount: number;
  perSheep: number;
  sharedPool: number; // sheepId = null boʻlgan, BUY dan boshqa xarajatlar
  sharedPerSheep: number;
  running: number; // FEED + MED
  feedingPct: number; // (FEED + MED) / BUY × 100, 1 kasr
  perSheepCost: Record<string, { purchase: number; linked: number; share: number; total: number }>;
}

export function computeTotals(sheep: CalcSheep[], expenses: CalcExpense[]): Totals {
  const sums = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
  for (const s of sheep) sums.BUY += s.purchasePrice;
  for (const e of expenses) sums[e.category] += e.amount;

  const total = CATEGORIES.reduce((a, c) => a + sums[c], 0);
  const active = sheep.filter((s) => s.status === 'ACTIVE');
  const activeCount = active.length;

  const sharedPool = expenses
    .filter((e) => e.sheepId === null && e.category !== 'BUY')
    .reduce((a, e) => a + e.amount, 0);
  const sharedPerSheep = activeCount ? Math.round(sharedPool / activeCount) : 0;

  const linked: Record<string, number> = {};
  for (const e of expenses) if (e.sheepId) linked[e.sheepId] = (linked[e.sheepId] ?? 0) + e.amount;

  const perSheepCost: Totals['perSheepCost'] = {};
  for (const s of sheep) {
    const share = s.status === 'ACTIVE' ? sharedPerSheep : 0;
    const l = linked[s.id] ?? 0;
    perSheepCost[s.id] = { purchase: s.purchasePrice, linked: l, share, total: s.purchasePrice + l + share };
  }

  const running = sums.FEED + sums.MED;
  const feedingPct = sums.BUY ? Math.round((running / sums.BUY) * 1000) / 10 : 0;

  return {
    sums,
    total,
    activeCount,
    perSheep: activeCount ? Math.round(total / activeCount) : 0,
    sharedPool,
    sharedPerSheep,
    running,
    feedingPct,
    perSheepCost,
  };
}

/** 18390000 → "18 390 000" (oddiy boʻsh joy bilan) */
export function fmt(n: number): string {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
    .format(Math.round(n))
    .replace(/[  ,]/g, ' ');
}

/** Ulush foizi: 0 < p < 1 boʻlsa bir kasr, aks holda butun */
export function pctLabel(part: number, total: number): string {
  if (!total) return '0%';
  const p = (part / total) * 100;
  return (p > 0 && p < 1 ? p.toFixed(1) : String(Math.round(p))) + '%';
}

/** Date → DD.MM.YYYY (Asia/Tashkent) */
export function fmtDate(d: Date | string): string {
  const date = typeof d === 'string' ? new Date(d) : d;
  const parts = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Asia/Tashkent',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${g('day')}.${g('month')}.${g('year')}`;
}

/** "75 000" / "75000 soʻm" → 75000; notoʻgʻri boʻlsa NaN */
export function parseAmount(v: string | number): number {
  if (typeof v === 'number') return Math.round(v);
  const d = v.replace(/[^\d]/g, '');
  return d ? parseInt(d, 10) : NaN;
}

export type Period = { kind: 'all' } | { kind: 'year'; year: number } | { kind: 'month'; year: number; month: number };

export function parsePeriod(p?: string | null): Period {
  if (p && /^\d{4}-\d{2}$/.test(p)) return { kind: 'month', year: +p.slice(0, 4), month: +p.slice(5, 7) };
  if (p && /^\d{4}$/.test(p)) return { kind: 'year', year: +p };
  return { kind: 'all' };
}

export function inPeriod(d: Date | null | undefined, period: Period): boolean {
  if (period.kind === 'all') return true;
  if (!d) return false;
  const y = d.getUTCFullYear();
  if (period.kind === 'year') return y === period.year;
  return y === period.year && d.getUTCMonth() + 1 === period.month;
}
