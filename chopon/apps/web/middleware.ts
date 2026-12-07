import { NextResponse, type NextRequest } from 'next/server';
import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

const intl = createMiddleware(routing);
const notificationsEnabled = process.env.NEXT_PUBLIC_FEATURE_NOTIFICATIONS === 'true';
const NOTIFICATIONS_RE = new RegExp(`^/(${routing.locales.join('|')})/notifications(?:/|$)`);

export default function middleware(req: NextRequest) {
  // Feature-flagged routes: answer a real 404 (the page itself also calls notFound()).
  if (!notificationsEnabled && NOTIFICATIONS_RE.test(req.nextUrl.pathname)) {
    const locale = req.nextUrl.pathname.split('/')[1];
    return NextResponse.rewrite(new URL(`/${locale}/__not-found__`, req.url), { status: 404 });
  }
  return intl(req);
}

export const config = {
  // Skip API proxy, Next internals and static files
  matcher: ['/', '/((?!api|_next|_vercel|.*\\..*).*)'],
};
