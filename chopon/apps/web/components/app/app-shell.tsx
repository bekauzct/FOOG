'use client';
import { useEffect, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeftRight, Bell, Boxes, Gift, LayoutDashboard, LogOut, Menu, Moon, Sprout, Sun, TrendingUp, Truck, X,
} from 'lucide-react';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { api, isApiError, setUnauthorizedHandler } from '@/lib/api';
import { useMe } from '@/lib/queries';
import { useUiStore } from '@/lib/store';
import { flags } from '@/lib/flags';
import { useRealtime } from '@/lib/ws';
import { cn } from '@/lib/cn';
import { Logo } from './logo';
import { GameClock } from './clock';
import { ErrorState, LoadingState, EmptyState } from './states';
import { InGameNote } from './money';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form';

const NAV = [
  { href: '/', key: 'dashboard', icon: LayoutDashboard },
  { href: '/farm', key: 'farm', icon: Sprout },
  { href: '/starter-kit', key: 'starterKit', icon: Gift },
  { href: '/warehouses', key: 'warehouses', icon: Boxes },
  { href: '/market', key: 'market', icon: TrendingUp },
  { href: '/logistics', key: 'logistics', icon: Truck },
  { href: '/transactions', key: 'transactions', icon: ArrowLeftRight },
  ...(flags.notifications ? [{ href: '/notifications', key: 'notifications', icon: Bell }] : []),
] as const;

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations('nav');
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-0.5" aria-label={t('menu')}>
      {NAV.map(({ href, key, icon: Icon }) => {
        const active = href === '/' ? pathname === '/' : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex items-center gap-2.5 rounded-md px-3 py-2 text-sm transition-colors',
              active
                ? 'bg-forest-700 text-white dark:bg-forest-600'
                : 'text-charcoal-700 hover:bg-cream-200 dark:text-charcoal-300 dark:hover:bg-charcoal-800',
            )}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden />
            {t(key)}
          </Link>
        );
      })}
    </nav>
  );
}

function LocaleSwitcher() {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const t = useTranslations('nav');
  return (
    <Select
      aria-label={t('language')}
      value={locale}
      onChange={(e) => router.replace(pathname, { locale: e.target.value })}
      className="h-8 w-auto py-0 text-xs"
    >
      {routing.locales.map((l) => (
        <option key={l} value={l}>
          {l.toUpperCase()}
        </option>
      ))}
    </Select>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const t = useTranslations();
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  useRealtime();
  const { orgId, setOrgId, sidebarOpen, setSidebarOpen, theme, toggleTheme } = useUiStore();

  useEffect(() => {
    setUnauthorizedHandler(() => {
      qc.clear();
      router.replace('/login');
    });
    return () => setUnauthorizedHandler(null);
  }, [qc, router]);

  // Default to the first org from /users/me; drop a stale persisted org id.
  useEffect(() => {
    const orgs = me.data?.organizations;
    if (!orgs) return;
    if (!orgId || !orgs.some((o) => o.id === orgId)) setOrgId(orgs[0]?.id ?? null);
  }, [me.data, orgId, setOrgId]);

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      /* ignore — we clear local state anyway */
    }
    qc.clear();
    setOrgId(null);
    router.replace('/login');
  };

  let body: ReactNode;
  if (me.isPending) body = <LoadingState rows={6} />;
  else if (me.isError) {
    body = isApiError(me.error) && me.error.status === 401 ? <LoadingState rows={2} /> : <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  } else if (me.data.organizations.length === 0) body = <EmptyState title={t('errors.noOrg')} />;
  else if (!orgId) body = <LoadingState rows={4} />;
  else body = children;

  const orgs = me.data?.organizations ?? [];

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[232px_1fr]">
      {/* Sidebar (desktop) */}
      <aside className="sticky top-0 hidden h-screen flex-col border-r border-cream-300 bg-cream-100 px-3 py-4 lg:flex dark:border-charcoal-800 dark:bg-charcoal-900">
        <Link href="/" className="mb-6 px-2">
          <Logo />
        </Link>
        <NavLinks />
        <div className="mt-auto space-y-2 px-2 text-[11px] leading-snug text-charcoal-500 dark:text-charcoal-400">
          <InGameNote />
          <p>{t('common.inGameHint')}</p>
        </div>
      </aside>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-charcoal-950/40" onClick={() => setSidebarOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-64 flex-col bg-cream-100 px-3 py-4 shadow-xl dark:bg-charcoal-900">
            <div className="mb-6 flex items-center justify-between px-2">
              <Logo />
              <Button variant="ghost" size="icon" onClick={() => setSidebarOpen(false)} aria-label={t('common.close')}>
                <X className="h-4 w-4" />
              </Button>
            </div>
            <NavLinks onNavigate={() => setSidebarOpen(false)} />
            <div className="mt-auto px-2">
              <InGameNote />
            </div>
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-cream-300 bg-cream/90 px-3 backdrop-blur sm:px-5 dark:border-charcoal-800 dark:bg-charcoal-950/90">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setSidebarOpen(true)} aria-label={t('nav.menu')}>
            <Menu className="h-5 w-5" />
          </Button>
          <Link href="/" className="lg:hidden">
            <Logo compact />
          </Link>
          <GameClock />
          <div className="ml-auto flex items-center gap-2">
            {orgs.length > 1 && (
              <Select
                aria-label={t('nav.organization')}
                value={orgId ?? ''}
                onChange={(e) => {
                  setOrgId(e.target.value);
                }}
                className="h-8 w-auto max-w-[180px] py-0 text-xs"
              >
                {orgs.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            )}
            {orgs.length === 1 && (
              <span className="hidden max-w-[180px] truncate text-xs text-charcoal-600 md:inline dark:text-charcoal-300" title={t('nav.organization')}>
                {orgs[0]!.name}
              </span>
            )}
            <LocaleSwitcher />
            <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label={t('nav.theme')}>
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            {me.data && (
              <span className="hidden text-xs font-medium sm:inline" title={me.data.roles.join(', ')}>
                {me.data.name}
              </span>
            )}
            <Button variant="ghost" size="icon" onClick={logout} aria-label={t('nav.logout')} title={t('nav.logout')}>
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 px-3 py-5 sm:px-5 lg:px-8">{body}</main>
      </div>
    </div>
  );
}
