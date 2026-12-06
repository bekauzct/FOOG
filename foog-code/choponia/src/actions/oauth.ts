'use server';
import { getUser } from '@/lib/auth';
import { checkAuthorize, issueCode, redirectWith, type AuthorizeParams } from '@/lib/oauth';

/** Foydalanuvchi "Ruxsat berish" yoki "Rad etish" ni bosganda — qaytish manzilini qaytaradi */
export async function decideAuthorize(p: AuthorizeParams, allow: boolean): Promise<{ url: string } | { error: string }> {
  const user = await getUser();
  if (!user) return { error: 'login' };
  const chk = await checkAuthorize(p);
  if (!chk.client) return { error: chk.error ?? 'invalid' };
  if ('redirect' in chk && chk.redirect) return { url: redirectWith(p.redirect_uri, { error: 'invalid_request', error_description: chk.error, state: p.state }) };
  if (!allow) return { url: redirectWith(p.redirect_uri, { error: 'access_denied', state: p.state }) };
  const code = await issueCode(user.id, p);
  return { url: redirectWith(p.redirect_uri, { code, state: p.state }) };
}
