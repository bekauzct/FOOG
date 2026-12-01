'use client';
import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import {
  BarChart3, ChevronDown, Home, Layers, LayoutGrid, LogOut, Menu, Play, Settings, Shield, Sparkles, Users, X,
} from 'lucide-react';
import { useAuth, useRequireRole } from '@/lib/auth';
import { Logo } from './brand';
import { PageLoader } from './ui';

const NAV = [
  { href: '/dashboard', label: 'Bosh sahifa', icon: Home },
  { href: '/quizzes', label: 'Quizlarim', icon: Layers },
  { href: '/ai', label: 'AI bilan quiz yaratish', icon: Sparkles, color: 'text-violet-500' },
  { href: '/sessions', label: 'Oʻyinlar / Sessiyalar', icon: Play, color: 'text-brand-600' },
  { href: '/results', label: 'Natijalar va tahlil', icon: BarChart3, color: 'text-brand-600' },
  { href: '/participants', label: 'Ishtirokchilar', icon: Users },
  { href: '/templates', label: 'Shablonlar', icon: LayoutGrid },
  { href: '/settings', label: 'Sozlamalar', icon: Settings },
];

const ROLE_LABEL = { teacher: 'Oʻqituvchi', admin: 'Administrator', player: 'Oʻyinchi' };

function Sidebar({ onNavigate, isAdmin }) {
  const path = usePathname();
  const items = isAdmin ? [...NAV, { href: '/admin', label: 'Admin panel', icon: Shield, color: 'text-red-500' }] : NAV;
  return (
    <nav className="flex flex-col gap-1">
      {items.map(({ href, label, icon: Icon, color }) => {
        const active = path === href || (href !== '/dashboard' && path.startsWith(href + '/')) || (href === '/quizzes' && path.startsWith('/quizzes'));
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            className={clsx(
              'flex items-center gap-3 rounded-xl px-4 py-3 text-[15px] font-medium transition',
              active ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25' : 'text-slate-700 hover:bg-slate-100',
            )}
          >
            <Icon className={clsx('h-5 w-5', !active && color)} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export default function AppShell({ children, title, subtitle }) {
  const { ready, user } = useRequireRole(['teacher', 'admin']);
  const { logout } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);

  if (!ready) return <PageLoader />;
  const isAdmin = user.role === 'admin';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-brand-50/40">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-100 bg-white/90 p-5 backdrop-blur lg:flex">
        <Link href="/dashboard" className="mb-8 block"><Logo /></Link>
        <Sidebar isAdmin={isAdmin} />
        <div className="mt-auto rounded-2xl bg-gradient-to-br from-brand-600 to-violet-600 p-4 text-white">
          <div className="text-sm font-semibold">Oʻyin oʻtkazasizmi?</div>
          <p className="mt-1 text-xs text-white/80">Quizni tanlang va PIN orqali oʻquvchilarni taklif qiling.</p>
          <Link href="/quizzes" className="mt-3 inline-block rounded-lg bg-white px-3 py-1.5 text-xs font-bold text-brand-700">Boshlash</Link>
        </div>
      </aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setDrawer(false)}>
          <div className="absolute inset-0 bg-slate-900/40" />
          <aside className="absolute inset-y-0 left-0 w-72 animate-rise bg-white p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mb-6 flex items-center justify-between">
              <Logo subtitle={false} />
              <button onClick={() => setDrawer(false)} aria-label="Yopish"><X className="h-6 w-6" /></button>
            </div>
            <Sidebar onNavigate={() => setDrawer(false)} isAdmin={isAdmin} />
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-slate-100 bg-white/80 backdrop-blur">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-6">
            <button className="rounded-lg p-2 hover:bg-slate-100 lg:hidden" onClick={() => setDrawer(true)} aria-label="Menyu">
              <Menu className="h-6 w-6" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg font-bold text-slate-900 sm:text-xl">
                {title ?? <>Xush kelibsiz, {user.name.split(' ')[0]}! <span className="inline-block animate-float">👋</span></>}
              </h1>
              <p className="hidden truncate text-sm text-slate-500 sm:block">
                {subtitle ?? 'Interaktiv quizlar yarating, oʻtkazing va natijalarni tahlil qiling.'}
              </p>
            </div>
            <div className="relative">
              <button onClick={() => setMenu((m) => !m)} className="flex items-center gap-2 rounded-xl p-1.5 hover:bg-slate-100">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-600 text-lg font-bold text-white">
                  {user.name[0]?.toUpperCase()}
                </div>
                <div className="hidden text-left sm:block">
                  <div className="text-sm font-semibold leading-tight">{user.name}</div>
                  <div className="text-xs text-slate-500">{ROLE_LABEL[user.role]}</div>
                </div>
                <ChevronDown className="hidden h-4 w-4 text-slate-400 sm:block" />
              </button>
              {menu && (
                <div className="absolute right-0 mt-2 w-48 animate-pop rounded-xl border border-slate-100 bg-white p-1 shadow-lg" onMouseLeave={() => setMenu(false)}>
                  <Link href="/settings" className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-slate-50"><Settings className="h-4 w-4" /> Sozlamalar</Link>
                  <button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50"><LogOut className="h-4 w-4" /> Chiqish</button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
