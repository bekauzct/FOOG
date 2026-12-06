'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { requestCode, verifyCode } from '@/actions/auth';
import { maskPhone, prettyPhone } from '@/lib/phone';

export function LoginForm({ next, basePath }: { next?: string; basePath: string }) {
  const t = useTranslations('auth');
  const c = useTranslations('common');
  const locale = useLocale();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [demo, setDemo] = useState<string | undefined>();
  const [err, setErr] = useState<string | null>(null);
  const [wait, setWait] = useState(0);
  const [pending, start] = useTransition();
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  function send() {
    setErr(null);
    if (phone.replace(/\D/g, '').length !== 12) {
      setErr(t('phoneErr'));
      return;
    }
    start(async () => {
      const r = await requestCode(phone, locale);
      if (!r.ok) {
        setErr(r.error === 'phone' ? t('phoneErr') : r.error === 'rate' ? t('tooMany', { m: r.retryMin ?? 1 }) : t('smsFail'));
        return;
      }
      setDemo(r.demoCode);
      setStep('code');
      setCode('');
      setWait(r.resendIn);
      setTimeout(() => codeRef.current?.focus(), 50);
    });
  }

  function verify(value = code) {
    setErr(null);
    if (!/^\d{6}$/.test(value)) {
      setErr(t('codeErr'));
      return;
    }
    start(async () => {
      const r = await verifyCode({ phone, code: value, locale, next });
      if (r.ok) {
        window.location.assign(basePath + r.next);
        return;
      }
      setErr(r.error === 'wrong' ? t('wrong', { n: r.left ?? 0 }) : r.error === 'rate' ? t('tooMany', { m: 60 }) : r.error === 'expired' ? t('expired') : t('codeErr'));
    });
  }

  if (step === 'phone') {
    return (
      <form
        className="form"
        style={{ padding: 0 }}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        noValidate
      >
        <label className="field">
          <span>{t('phone')}</span>
          <input
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="+998 90 123 45 67"
            value={phone}
            onFocus={() => !phone && setPhone('+998 ')}
            onChange={(e) => setPhone(maskPhone(e.target.value))}
            aria-invalid={!!err}
            aria-describedby="login-err"
            autoFocus
          />
        </label>
        {err && <span className="err" id="login-err" role="alert">{err}</span>}
        <button className="btn btn-g" type="submit" disabled={pending}>{pending ? c('loading') : t('send')}</button>
        <p className="small">{t('demoHint')}</p>
      </form>
    );
  }

  return (
    <form
      className="form"
      style={{ padding: 0 }}
      onSubmit={(e) => {
        e.preventDefault();
        verify();
      }}
      noValidate
    >
      <p style={{ fontSize: 16 }}>{t('sentTo', { phone: prettyPhone(phone) })}</p>
      {demo && (
        <div className="status info">
          {t('demo')} <b className="mono" style={{ fontSize: 20, letterSpacing: '.1em' }}>{demo}</b>
        </div>
      )}
      <label className="field">
        <span>{t('code')}</span>
        <input
          ref={codeRef}
          className="otp"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 6);
            setCode(v);
            if (v.length === 6) verify(v);
          }}
          aria-invalid={!!err}
          aria-describedby="code-err"
        />
      </label>
      {err && <span className="err" id="code-err" role="alert">{err}</span>}
      <button className="btn btn-g" type="submit" disabled={pending}>{pending ? c('loading') : t('verify')}</button>
      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <button type="button" className="linkbtn" onClick={() => { setStep('phone'); setErr(null); }}>{t('change')}</button>
        <button type="button" className="linkbtn" disabled={wait > 0 || pending} onClick={send}>
          {wait > 0 ? t('resendIn', { s: wait }) : t('resend')}
        </button>
      </div>
    </form>
  );
}
