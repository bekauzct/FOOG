export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '/choponia';

/** Saytning tashqi manzili (basePath bilan, oxirida / siz), masalan https://foog.uz/choponia */
export function siteUrl(): string {
  return (process.env.SITE_URL ?? `http://localhost:3100${BASE_PATH}`).replace(/\/$/, '');
}

/** Saytning origin qismi, masalan https://foog.uz */
export function siteOrigin(): string {
  return new URL(siteUrl()).origin;
}
