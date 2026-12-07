import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
      <p className="text-4xl font-semibold text-forest-700">404</p>
      <p className="text-sm text-charcoal-500">Sahifa topilmadi · Page not found</p>
      <Link href="/" className="text-sm font-medium text-forest-700 underline underline-offset-4">Cho‘pon AI</Link>
    </div>
  );
}
