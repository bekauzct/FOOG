import type { MetadataRoute } from 'next';
import { siteUrl, BASE_PATH } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: `${BASE_PATH}/`, disallow: [`${BASE_PATH}/api/`, `${BASE_PATH}/uz/kabinet`, `${BASE_PATH}/ru/kabinet`, `${BASE_PATH}/en/kabinet`] },
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
