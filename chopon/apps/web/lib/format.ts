/**
 * Formatting helpers. Money is tiyin as an integer string (1 VSOM = 100 tiyin) and is
 * handled with BigInt only — never JS number. Quantities are decimal strings, handled as strings.
 */

export const TIYIN_PER_VSOM = 100n;

type Seps = { group: string; decimal: string };

function seps(locale: string): Seps {
  if (locale === 'en') return { group: ',', decimal: '.' };
  // uz / ru: narrow no-break space grouping, comma decimal → "5 000,00"
  return { group: ' ', decimal: ',' };
}

function groupDigits(int: string, sep: string): string {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

export function toBigInt(v: string | number | bigint | null | undefined): bigint | null {
  if (v === null || v === undefined || v === '') return null;
  try {
    if (typeof v === 'bigint') return v;
    if (typeof v === 'number') return Number.isInteger(v) ? BigInt(v) : null;
    const s = String(v).trim();
    if (!/^-?\d+$/.test(s)) return null;
    return BigInt(s);
  } catch {
    return null;
  }
}

export interface MoneyFormatOpts {
  /** append " VSOM" (default true) */
  unit?: boolean;
  /** always show + for positive values */
  signed?: boolean;
  /** hide the tiyin part when it is 00 */
  compactZeroFraction?: boolean;
}

/** "500000" → "5 000,00 VSOM" (uz). Returns "—" for missing/invalid input. */
export function formatTiyin(v: string | number | bigint | null | undefined, locale = 'uz', opts: MoneyFormatOpts = {}): string {
  const n = toBigInt(v);
  if (n === null) return '—';
  const { group, decimal } = seps(locale);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const whole = groupDigits((abs / TIYIN_PER_VSOM).toString(), group);
  const frac = (abs % TIYIN_PER_VSOM).toString().padStart(2, '0');
  const body = opts.compactZeroFraction && frac === '00' ? whole : `${whole}${decimal}${frac}`;
  const sign = neg ? '−' : opts.signed && abs > 0n ? '+' : '';
  return `${sign}${body}${opts.unit === false ? '' : ' VSOM'}`;
}

export function moneySign(v: string | null | undefined): -1 | 0 | 1 {
  const n = toBigInt(v);
  if (n === null || n === 0n) return 0;
  return n < 0n ? -1 : 1;
}

export function addTiyin(...vals: Array<string | null | undefined>): string {
  let sum = 0n;
  for (const v of vals) sum += toBigInt(v) ?? 0n;
  return sum.toString();
}

/**
 * Parse a user-typed VSOM amount ("1 250,5" / "1250.50") into a tiyin string.
 * Returns null if invalid or more than 2 fraction digits. Pure string math.
 */
export function parseVsomToTiyin(input: string): string | null {
  const s = input.replace(/[\s  ]/g, '').replace(',', '.');
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m) return null;
  const whole = BigInt(m[1]!);
  const frac = BigInt((m[2] ?? '').padEnd(2, '0') || '0');
  return (whole * TIYIN_PER_VSOM + frac).toString();
}

/** Validate a decimal quantity string typed by the user ("0,36" → "0.36"). */
export function normalizeQuantity(input: string, maxScale = 4): string | null {
  const s = input.replace(/[\s  ]/g, '').replace(',', '.');
  const re = new RegExp(`^\\d+(?:\\.\\d{1,${maxScale}})?$`);
  if (!re.test(s)) return null;
  if (/^0+(?:\.0+)?$/.test(s)) return null; // must be > 0
  return s.replace(/^0+(?=\d)/, '');
}

/** "18.4000" → "18,4" (uz). Pure string formatting of decimal strings. */
export function formatQty(v: string | number | null | undefined, locale = 'uz', unit?: string | null): string {
  if (v === null || v === undefined || v === '') return '—';
  const s = String(v).trim();
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return s;
  const { group, decimal } = seps(locale);
  const frac = (m[3] ?? '').replace(/0+$/, '');
  const body = `${m[1] ? '−' : ''}${groupDigits(m[2]!, group)}${frac ? decimal + frac : ''}`;
  return unit ? `${body} ${unitLabel(unit, locale)}` : body;
}

const UNIT_LABELS: Record<string, Record<string, string>> = {
  uz: { kg: 'kg', l: 'l', pcs: 'dona', head: 'bosh', kwh: 'kVt·soat', m3: 'm³' },
  ru: { kg: 'кг', l: 'л', pcs: 'шт', head: 'гол.', kwh: 'кВт·ч', m3: 'м³' },
  en: { kg: 'kg', l: 'L', pcs: 'pcs', head: 'head', kwh: 'kWh', m3: 'm³' },
};

export function unitLabel(unit: string, locale = 'uz'): string {
  return UNIT_LABELS[locale]?.[unit] ?? unit;
}

/** Basis points (0..10000) → percent number for bars (display only). */
export function bpToPct(bp: number | string | null | undefined): number {
  const n = typeof bp === 'string' ? parseInt(bp, 10) : bp ?? 0;
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n / 100));
}

export function formatDateTime(iso: string | null | undefined, locale = 'uz'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const tag = locale === 'uz' ? 'uz-Latn-UZ' : locale === 'ru' ? 'ru-RU' : 'en-GB';
  try {
    return new Intl.DateTimeFormat(tag, { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Tashkent' }).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export const TICKS_PER_DAY = 24;

/**
 * Game tick → { day, hour } for display. The API's gameDay is 0-based (tick / ticksPerGameDay);
 * humans see day N+1 everywhere (clock, expiry, charts) for consistency.
 */
export function tickToGameTime(tick: string | number | null | undefined, ticksPerDay = TICKS_PER_DAY): { day: string; hour: number } | null {
  const t = toBigInt(tick as string);
  if (t === null) return null;
  const tpd = BigInt(ticksPerDay > 0 ? ticksPerDay : TICKS_PER_DAY);
  const day = t / tpd + 1n;
  const hour = Number(((t % tpd) * 24n) / tpd); // scale to a 24h dial if tpd != 24
  return { day: day.toString(), hour };
}

/** API gameDay (0-based) → human day label number. */
export function humanDay(gameDay: string | number | null | undefined): string {
  const d = toBigInt(gameDay as string);
  return d === null ? '—' : (d + 1n).toString();
}

export function shortId(id: string | null | undefined): string {
  return id ? id.slice(0, 8) : '—';
}
