import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

export default createMiddleware(routing);

export const config = {
  // API, OAuth/MCP, statik fayllar va .well-known lokalizatsiya qilinmaydi
  matcher: ['/', '/((?!api|oauth|mcp|_next|_vercel|\\.well-known|img|brand|robots\\.txt|sitemap\\.xml|.*\\..*).*)'],
};
