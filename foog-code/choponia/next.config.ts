import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

// Sayt foog.uz/choponia ostida ishlaydi. Boshqa yoʻl kerak boʻlsa BASE_PATH ni oʻzgartiring
// (build vaqtida beriladi, masalan BASE_PATH= npm run build — domen ildizi uchun).
const basePath = process.env.BASE_PATH ?? '/choponia';

const nextConfig: NextConfig = {
  basePath: basePath || undefined,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  poweredByHeader: false,
  images: { unoptimized: false },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
