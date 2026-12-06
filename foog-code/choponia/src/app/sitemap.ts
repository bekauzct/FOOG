import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/site';

export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  const langs = (path: string) => ({ languages: { uz: `${base}/uz${path}`, ru: `${base}/ru${path}`, en: `${base}/en${path}` } });
  return ['uz', 'ru', 'en'].flatMap((l) => [
    { url: `${base}/${l}`, changeFrequency: 'weekly' as const, priority: 1, alternates: langs('') },
    { url: `${base}/${l}/maxfiylik`, changeFrequency: 'yearly' as const, priority: 0.3, alternates: langs('/maxfiylik') },
  ]);
}
