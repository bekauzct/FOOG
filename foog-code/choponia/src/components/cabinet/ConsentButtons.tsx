'use client';
import { useState, useTransition } from 'react';
import { decideAuthorize } from '@/actions/oauth';
import type { AuthorizeParams } from '@/lib/oauth';

export function ConsentButtons({ params, allow, deny }: { params: AuthorizeParams; allow: string; deny: string }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const go = (ok: boolean) =>
    start(async () => {
      const r = await decideAuthorize(params, ok);
      if ('url' in r) window.location.assign(r.url);
      else setErr(r.error);
    });
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <button className="btn btn-g" disabled={pending} onClick={() => go(true)}>{allow}</button>
      <button className="btn btn-ghost" disabled={pending} onClick={() => go(false)}>{deny}</button>
      {err && <span className="err" role="alert">{err}</span>}
    </div>
  );
}
