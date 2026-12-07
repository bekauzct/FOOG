import { env } from '../../common/env';

/**
 * Identity settings. Toggleable flags are read live from process.env (tests flip them);
 * secrets/TTLs come from the validated, cached env().
 */
export function identityConfig() {
  const e = env();
  return {
    jwtSecret: e.JWT_SECRET,
    accessTtlSeconds: Number(process.env.ACCESS_TTL_SECONDS ?? e.ACCESS_TTL_SECONDS),
    refreshTtlDays: Number(process.env.REFRESH_TTL_DAYS ?? e.REFRESH_TTL_DAYS),
    devLogin: (process.env.AUTH_DEV_LOGIN ?? 'false') === 'true' && process.env.NODE_ENV !== 'production',
    worldCode: process.env.WORLD_CODE || 'main',
    telegramBotUsername: process.env.TELEGRAM_BOT_USERNAME ?? '',
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN ?? '',
    telegramWebhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET ?? '',
    nonceTtlSeconds: 600,
    secureCookies: process.env.NODE_ENV === 'production',
  };
}

export const COOKIE_ACCESS = 'chopon_at';
export const COOKIE_REFRESH = 'chopon_rt';
export const COOKIE_CSRF = 'chopon_csrf';
// Browser-visible path of the auth routes. Behind a sub-path proxy (foog.uz/ai_invest) set PUBLIC_PATH_PREFIX=/ai_invest.
export const REFRESH_COOKIE_PATH = `${(process.env.PUBLIC_PATH_PREFIX ?? '').replace(/\/$/, '')}/api/v1/auth`;
