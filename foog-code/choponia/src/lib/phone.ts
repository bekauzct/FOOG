/** Har qanday yozuvdan +998XXXXXXXXX (12 raqam) yoki null */
export function normalizePhone(v: string): string | null {
  let d = v.replace(/\D/g, '');
  if (d.length === 9) d = '998' + d;
  if (d.length !== 12 || !d.startsWith('998')) return null;
  return '+' + d;
}

/** Input maskasi: +998 XX XXX XX XX */
export function maskPhone(v: string): string {
  let d = v.replace(/\D/g, '');
  if (d.startsWith('998')) d = d.slice(3);
  d = d.slice(0, 9);
  const p = [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean);
  return '+998' + (p.length ? ' ' + p.join(' ') : '');
}

/** +998901234567 → +998 90 123 45 67 */
export function prettyPhone(p: string): string {
  return maskPhone(p);
}
