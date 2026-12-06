'use client';
import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { saveProfileAction, createTokenAction, revokeTokenAction } from '@/actions/farm';
import { logoutAll } from '@/actions/auth';
import regions from '@/data/regions.json';

interface Tok { id: string; name: string; prefix?: string; created: string; lastUsed: string | null }

function Copy({ text }: { text: string }) {
  const c = useTranslations('common');
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      className="chip"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setOk(true);
        setTimeout(() => setOk(false), 1500);
      }}
    >
      {ok ? c('copied') : c('copy')}
    </button>
  );
}

export function SettingsView(props: {
  profile: { name: string; phone: string; farmName: string; region: string; locale: string };
  mcpUrl: string;
  tokens: Tok[];
  apps: Tok[];
}) {
  const t = useTranslations('settings');
  const c = useTranslations('common');
  const locale = useLocale() as 'uz' | 'ru' | 'en';
  const router = useRouter();
  const [pending, start] = useTransition();
  const [p, setP] = useState(props.profile);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [errField, setErrField] = useState<string | null>(null);
  const [tokName, setTokName] = useState('');
  const [newTok, setNewTok] = useState<string | null>(null);

  function saveProfile() {
    setMsg(null);
    setErrField(null);
    start(async () => {
      const r = await saveProfileAction({ name: p.name, farmName: p.farmName, region: p.region, locale: p.locale });
      if (!r.ok) {
        setErrField(r.error);
        return setMsg({ ok: false, text: t('nameErr') });
      }
      setMsg({ ok: true, text: t('saved') });
      if (p.locale !== locale) router.replace('/kabinet/sozlamalar', { locale: p.locale as 'uz' });
      else router.refresh();
    });
  }

  const tokenExample = newTok ?? 'chp_…';
  const cliExample = `claude mcp add --transport http chopon ${props.mcpUrl} \\\n  --header "Authorization: Bearer ${tokenExample}"`;
  const jsonExample = JSON.stringify({ mcpServers: { chopon: { type: 'http', url: props.mcpUrl, headers: { Authorization: `Bearer ${tokenExample}` } } } }, null, 2);

  return (
    <>
      <div className="cab-title"><h1>{t('title')}</h1></div>
      {!props.profile.name && <div className="status info">{t('welcome')}</div>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>
        <form className="card" style={{ flex: '1 1 360px', minWidth: 0 }} onSubmit={(e) => { e.preventDefault(); saveProfile(); }} noValidate>
          <h2>{t('profile')}</h2>
          <div className="cab-form" style={{ border: 0, padding: 0 }}>
            <label className="field">{t('yourName')}<input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} autoComplete="name" maxLength={60} aria-invalid={errField === 'name'} /></label>
            <label className="field">{t('phone')}<input value={p.phone} disabled className="mono" /></label>
            <label className="field">{t('farmName')}<input value={p.farmName} onChange={(e) => setP({ ...p, farmName: e.target.value })} maxLength={80} aria-invalid={errField === 'farmName'} /></label>
            <label className="field">{t('region')}
              <select value={p.region} onChange={(e) => setP({ ...p, region: e.target.value })}>
                <option value="">—</option>
                {regions.map((r) => <option key={r.id} value={r.id}>{r[locale]}</option>)}
              </select>
            </label>
            <label className="field">{t('language')}
              <select value={p.locale} onChange={(e) => setP({ ...p, locale: e.target.value })}>
                <option value="uz">Oʻzbekcha</option>
                <option value="ru">Русский</option>
                <option value="en">English</option>
              </select>
            </label>
            <button className="btn btn-g btn-sm" type="submit" disabled={pending}>{c('save')}</button>
            <div role="status" aria-live="polite">{msg && <div className={`status ${msg.ok ? 'ok' : 'bad'}`}>{msg.text}</div>}</div>
          </div>
        </form>

        <section className="card" id="mcp" style={{ flex: '2 1 480px', minWidth: 0 }}>
          <h2>{t('mcpTitle')}</h2>
          <p style={{ color: 'var(--ink2)', fontSize: 16 }}>{t('mcpText')}</p>
          <div style={{ display: 'grid', gap: 6 }}>
            <strong style={{ fontSize: 14 }}>{t('mcpUrl')}</strong>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <code className="code" style={{ flex: 1 }} data-testid="mcp-url">{props.mcpUrl}</code>
              <Copy text={props.mcpUrl} />
            </div>
            <span className="small">{t('mcpOauth')}</span>
          </div>

          <div style={{ display: 'grid', gap: 8 }}>
            <strong style={{ fontSize: 14 }}>{t('mcpToken')}</strong>
            <form
              style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
              onSubmit={(e) => {
                e.preventDefault();
                start(async () => {
                  const r = await createTokenAction(tokName);
                  if (r.ok) {
                    setNewTok(r.token);
                    setTokName('');
                    router.refresh();
                  }
                });
              }}
            >
              <input className="input-sm" style={{ flex: '1 1 200px', minHeight: 48 }} placeholder={t('tokenNamePh')} aria-label={t('tokenName')} value={tokName} onChange={(e) => setTokName(e.target.value)} maxLength={60} />
              <button className="btn btn-ink btn-sm" type="submit" disabled={pending}>{t('createToken')}</button>
            </form>
            {newTok && (
              <div className="status info" style={{ display: 'grid', gap: 8 }}>
                <span>{t('tokenOnce')}</span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <code className="code" style={{ flex: 1 }} data-testid="new-token">{newTok}</code>
                  <Copy text={newTok} />
                </div>
              </div>
            )}
          </div>

          <details>
            <summary style={{ cursor: 'pointer', fontWeight: 700, padding: '12px 0' }}>{t('example')}</summary>
            <div style={{ display: 'grid', gap: 8 }}>
              <span className="small">Claude Code</span>
              <pre className="code">{cliExample}</pre>
              <span className="small">Cursor / Claude Desktop (mcp.json)</span>
              <pre className="code">{jsonExample}</pre>
            </div>
          </details>

          <div style={{ display: 'grid', gap: 8 }}>
            <strong style={{ fontSize: 14 }}>{t('tokens')}</strong>
            {props.tokens.length === 0 && <span className="small">{t('noTokens')}</span>}
            {props.tokens.map((tk) => (
              <div key={tk.id} className="sheep-row" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
                <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                  <strong>{tk.name} <span className="mono small">{tk.prefix}…</span></strong>
                  <span className="small">{tk.created} · {t('lastUsed')}: {tk.lastUsed ?? t('never')}</span>
                </div>
                <button className="btn btn-danger btn-sm" disabled={pending} onClick={() => start(async () => { await revokeTokenAction(tk.id); router.refresh(); })}>{t('revoke')}</button>
              </div>
            ))}
          </div>

          {props.apps.length > 0 && (
            <div style={{ display: 'grid', gap: 8 }}>
              <strong style={{ fontSize: 14 }}>{t('oauthApps')}</strong>
              {props.apps.map((a) => (
                <div key={a.id} className="sheep-row" style={{ gridTemplateColumns: 'minmax(0,1fr) auto' }}>
                  <div style={{ display: 'grid', gap: 2, minWidth: 0 }}>
                    <strong>{a.name}</strong>
                    <span className="small">{a.created} · {t('lastUsed')}: {a.lastUsed ?? t('never')}</span>
                  </div>
                  <button className="btn btn-danger btn-sm" disabled={pending} onClick={() => start(async () => { await revokeTokenAction(a.id); router.refresh(); })}>{t('revoke')}</button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="card card-sand" style={{ justifyItems: 'start' }}>
        <h2>{t('danger')}</h2>
        <button
          className="btn btn-danger btn-sm"
          onClick={() => start(async () => { await logoutAll(); window.location.assign(window.location.pathname.replace(/\/kabinet.*$/, '/kirish')); })}
        >
          {t('logoutAll')}
        </button>
      </section>
    </>
  );
}
