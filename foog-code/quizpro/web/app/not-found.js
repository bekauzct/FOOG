import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="game-bg flex min-h-screen flex-col items-center justify-center gap-4 text-center text-white">
      <div className="text-7xl font-extrabold">404</div>
      <div className="text-xl">Sahifa topilmadi</div>
      <Link href="/" className="rounded-xl bg-amber-400 px-5 py-2.5 font-semibold text-slate-900">Bosh sahifa</Link>
    </div>
  );
}
