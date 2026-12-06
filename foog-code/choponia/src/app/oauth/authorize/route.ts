import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { siteUrl } from '@/lib/site';

// /oauth/authorize → tilga mos rozilik sahifasiga (/{locale}/ruxsat) yoʻnaltiradi
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  let locale = jar.get('chopon-lang')?.value;
  if (!locale || !['uz', 'ru', 'en'].includes(locale)) {
    const al = (await headers()).get('accept-language') ?? '';
    locale = al.startsWith('ru') ? 'ru' : al.startsWith('en') ? 'en' : 'uz';
  }
  return NextResponse.redirect(`${siteUrl()}/${locale}/ruxsat${url.search}`, 302);
}
