import { defineRouting } from 'next-intl/routing';

export const routing = defineRouting({
  locales: ['uz', 'ru', 'en'],
  defaultLocale: 'uz',
  localePrefix: 'always',
  localeCookie: { name: 'chopon-lang', maxAge: 365 * 86400 },
});

export type Locale = (typeof routing.locales)[number];
