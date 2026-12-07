'use client';
import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Send, FlaskConical } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { api, qk, type TelegramStart } from '@/lib/api';
import { flags } from '@/lib/flags';
import { useUiStore } from '@/lib/store';
import { Logo } from '@/components/app/logo';
import { InGameNote } from '@/components/app/money';
import { useErrorMessage } from '@/components/app/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Label } from '@/components/ui/form';

const POLL_INTERVAL_MS = 2000;
const DEFAULT_TTL_MS = 5 * 60_000;

type Phase = 'idle' | 'starting' | 'waiting' | 'expired' | 'success';

export function LoginView() {
  const t = useTranslations('login');
  const router = useRouter();
  const qc = useQueryClient();
  const setOrgId = useUiStore((s) => s.setOrgId);
  const errMsg = useErrorMessage();
  const [phase, setPhase] = useState<Phase>('idle');
  const [start, setStart] = useState<TelegramStart | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [devName, setDevName] = useState('');
  const [devPhone, setDevPhone] = useState('+998');
  const [devBusy, setDevBusy] = useState(false);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const onSignedIn = async () => {
    setPhase('success');
    setOrgId(null); // re-pick default org from /users/me
    qc.clear();
    await qc.prefetchQuery({ queryKey: qk.me, queryFn: api.me });
    router.replace('/');
  };

  const poll = (s: TelegramStart, deadline: number) => {
    timer.current = setTimeout(async () => {
      if (Date.now() > deadline) {
        setPhase('expired');
        return;
      }
      try {
        const r = await api.telegramVerify(s.nonce);
        if (r.status === 'ok') return void onSignedIn();
        if (r.status === 'expired') return void setPhase('expired');
      } catch (e) {
        // 4xx other than "pending"-like → stop and show; network errors → keep polling
        const status = (e as { status?: number }).status ?? 0;
        if (status >= 400 && status < 500 && status !== 425 && status !== 409) {
          setError(errMsg(e));
          setPhase('idle');
          return;
        }
      }
      poll(s, deadline);
    }, POLL_INTERVAL_MS);
  };

  const startTelegram = async () => {
    setError(null);
    setPhase('starting');
    try {
      const s = await api.telegramStart();
      setStart(s);
      setPhase('waiting');
      window.open(s.botUrl, '_blank', 'noopener,noreferrer');
      const exp = s.expiresAt ? new Date(s.expiresAt).getTime() : NaN;
      poll(s, Number.isFinite(exp) ? exp : Date.now() + DEFAULT_TTL_MS);
    } catch (e) {
      setError(errMsg(e));
      setPhase('idle');
    }
  };

  const devLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!devName.trim() || !/^\+?\d{9,15}$/.test(devPhone.replace(/[\s-]/g, ''))) return;
    setError(null);
    setDevBusy(true);
    try {
      await api.devLogin({ name: devName.trim(), phone: devPhone.replace(/[\s-]/g, '') });
      await onSignedIn();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setDevBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-b from-cream to-cream-200 px-4 py-10 dark:from-charcoal-950 dark:to-charcoal-900">
      <div className="w-full max-w-md space-y-4">
        <div className="flex flex-col items-center gap-2 text-center">
          <Logo />
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">{t('title')}</h1>
          <p className="text-sm text-charcoal-500 dark:text-charcoal-400">{t('subtitle')}</p>
        </div>

        <Card>
          <CardContent className="space-y-4 p-5">
            {phase === 'waiting' && start ? (
              <div className="space-y-3 text-center">
                <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-forest-600 border-r-transparent" aria-hidden />
                <p className="text-sm" aria-live="polite">{t('waiting')}</p>
                <a
                  href={start.botUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-forest-700 underline underline-offset-4 dark:text-forest-300"
                >
                  {t('openTelegram')} <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                </a>
              </div>
            ) : phase === 'expired' ? (
              <div className="space-y-3 text-center">
                <p className="text-sm text-clay-600">{t('expired')}</p>
                <Button onClick={startTelegram} className="w-full">{t('restart')}</Button>
              </div>
            ) : phase === 'success' ? (
              <p className="text-center text-sm text-forest-700 dark:text-forest-300" aria-live="polite">{t('success')}</p>
            ) : (
              <Button size="lg" className="w-full bg-[#2481cc] hover:bg-[#1f6fb0] dark:bg-[#2481cc] dark:text-white" onClick={startTelegram} loading={phase === 'starting'}>
                <Send className="h-4 w-4" aria-hidden />
                {phase === 'starting' ? t('starting') : t('telegramButton')}
              </Button>
            )}
            {error && (
              <p className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800 dark:bg-red-950 dark:text-red-200" role="alert">
                {error}
              </p>
            )}
          </CardContent>
        </Card>

        {flags.devLogin && (
          <Card className="border-dashed border-wheat-400 dark:border-wheat-700">
            <CardContent className="p-5">
              <div className="mb-3 flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-wheat-600" aria-hidden />
                <h2 className="text-sm font-semibold">{t('devTitle')}</h2>
              </div>
              <p className="mb-3 text-xs text-charcoal-500">{t('devHint')}</p>
              <form onSubmit={devLogin} className="space-y-3">
                <div>
                  <Label htmlFor="dev-name">{t('name')}</Label>
                  <Input id="dev-name" value={devName} onChange={(e) => setDevName(e.target.value)} required maxLength={64} autoComplete="off" />
                </div>
                <div>
                  <Label htmlFor="dev-phone">{t('phone')}</Label>
                  <Input
                    id="dev-phone"
                    type="tel"
                    value={devPhone}
                    onChange={(e) => setDevPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
                    placeholder="+998901112233"
                    required
                    maxLength={20}
                    autoComplete="off"
                  />
                  <p className="mt-1 text-[11px] text-charcoal-500">{t('phoneHint')}</p>
                </div>
                <Button type="submit" variant="accent" className="w-full" loading={devBusy}>
                  {t('devSubmit')}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        <div className="space-y-1 text-center">
          <InGameNote />
          <p className="text-[11px] text-charcoal-500">{t('disclaimer')}</p>
        </div>
      </div>
    </div>
  );
}
