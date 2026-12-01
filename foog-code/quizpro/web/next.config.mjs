/** @type {import('next').NextConfig} */
// NEXT_PUBLIC_BASE_PATH: boshqa saytning ichki yo‘lida ishlash uchun (masalan foog.uz/quizpro -> "/quizpro")
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/$/, '');
const nextConfig = {
  output: 'standalone',
  basePath: basePath || undefined,
  reactStrictMode: true,
  poweredByHeader: false,
};
export default nextConfig;
