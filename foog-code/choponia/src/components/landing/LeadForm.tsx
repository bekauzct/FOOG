'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { submitLead, type LeadState } from '@/actions/lead';
import { maskPhone } from '@/lib/phone';
import regions from '@/data/regions.json';

export function LeadForm() {
  const t = useTranslations('landing');
  const locale = useLocale() as 'uz' | 'ru' | 'en';
  const [state, action, pending] = useActionState<LeadState, FormData>(submitLead, null);
  const [phone, setPhone] = useState('');
  const [errs, setErrs] = useState<NonNullable<LeadState>['errors']>({});
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      formRef.current?.reset();
      setPhone('');
      setErrs({});
    } else if (state.errors) {
      setErrs(state.errors);
      const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      first?.focus();
    }
  }, [state]);

  // Brauzer tomonidagi tez tekshiruv (server baribir Zod bilan tekshiradi)
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const f = e.currentTarget.elements as unknown as Record<string, HTMLInputElement>;
    const next = {
      name: f.name.value.trim().length < 2 || undefined,
      phone: f.phone.value.replace(/\D/g, '').length !== 12 || undefined,
      region: !f.region.value || undefined,
    } as NonNullable<LeadState>['errors'];
    const clean = Object.fromEntries(Object.entries(next ?? {}).filter(([, v]) => v)) as NonNullable<LeadState>['errors'];
    if (clean && Object.keys(clean).length) {
      e.preventDefault();
      setErrs(clean);
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
    }
  }

  const clear = (k: 'name' | 'phone' | 'region') => errs?.[k] && setErrs({ ...errs, [k]: undefined });

  return (
    <form ref={formRef} className="form lead-form reveal" action={action} onSubmit={onSubmit} noValidate>
      <input type="hidden" name="locale" value={locale} />
      <label className="field">
        <span>{t('l_name')}</span>
        <input name="name" autoComplete="name" required minLength={2} aria-invalid={!!errs?.name} aria-describedby="e-name" onInput={() => clear('name')} />
        {errs?.name && <span className="err" id="e-name">{t('e_name')}</span>}
      </label>
      <label className="field">
        <span>{t('l_phone')}</span>
        <input
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+998 90 123 45 67"
          required
          value={phone}
          onFocus={() => !phone && setPhone('+998 ')}
          onChange={(e) => {
            setPhone(maskPhone(e.target.value));
            clear('phone');
          }}
          aria-invalid={!!errs?.phone}
          aria-describedby="e-phone"
        />
        {errs?.phone && <span className="err" id="e-phone">{t('e_phone')}</span>}
      </label>
      <div className="row2">
        <label className="field">
          <span>{t('l_reg')}</span>
          <select name="region" required defaultValue="" aria-invalid={!!errs?.region} aria-describedby="e-reg" onChange={() => clear('region')}>
            <option value="">{t('r0')}</option>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r[locale]}
              </option>
            ))}
            <option value="other">{t('r15')}</option>
          </select>
          {errs?.region && <span className="err" id="e-reg">{t('e_reg')}</span>}
        </label>
        <label className="field">
          <span>{t('l_cnt')}</span>
          <input name="count" type="number" inputMode="numeric" min={1} max={1000000} placeholder="250" />
        </label>
      </div>
      <label className="field">
        <span>{t('l_msg')}</span>
        <textarea name="msg" maxLength={1000} />
      </label>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
      <button className="btn btn-g" type="submit" disabled={pending}>
        {pending ? t('sending') : t('l_send')}
      </button>
      <p className="consent">{t('l_cons')}</p>
      <div role="status" aria-live="polite">
        {state?.ok && <div className="status ok">{t('ok')}</div>}
        {state && !state.ok && state.error && <div className="status bad">{t('fail')}</div>}
      </div>
    </form>
  );
}
