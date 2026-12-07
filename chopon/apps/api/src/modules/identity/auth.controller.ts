import { Body, Controller, Get, Headers, HttpCode, NotFoundException, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../../common/auth/auth.contract';
import { AppError, Errors } from '../../common/errors';
import { AuthService, ClientMeta, IssuedTokens, LOCALES, normalizePhone } from './auth.service';
import { assertCsrf, AuthGuard, safeEqual } from './guards';
import { COOKIE_ACCESS, COOKIE_CSRF, COOKIE_REFRESH, identityConfig, REFRESH_COOKIE_PATH } from './identity.config';
import { randomToken } from './tokens';

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body ?? {});
  if (!r.success) throw Errors.validation({ issues: r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
  return r.data;
}

const meta = (req: Request): ClientMeta => ({ ip: req.ip, userAgent: req.headers['user-agent'] });

function setAuthCookies(res: Response, t: IssuedTokens) {
  const cfg = identityConfig();
  const base = { sameSite: 'lax' as const, secure: cfg.secureCookies };
  res.cookie(COOKIE_ACCESS, t.accessToken, { ...base, httpOnly: true, path: '/', maxAge: cfg.accessTtlSeconds * 1000 });
  res.cookie(COOKIE_REFRESH, t.refreshToken, { ...base, httpOnly: true, path: REFRESH_COOKIE_PATH, expires: t.refreshExpiresAt });
  res.cookie(COOKIE_CSRF, randomToken(24), { ...base, httpOnly: false, path: '/', expires: t.refreshExpiresAt });
}

function clearAuthCookies(res: Response) {
  res.clearCookie(COOKIE_ACCESS, { path: '/' });
  res.clearCookie(COOKIE_REFRESH, { path: REFRESH_COOKIE_PATH });
  res.clearCookie(COOKIE_CSRF, { path: '/' });
}

const tokenBody = (t: IssuedTokens) => ({
  accessToken: t.accessToken,
  refreshToken: t.refreshToken,
  accessExpiresIn: t.accessExpiresIn,
  refreshExpiresAt: t.refreshExpiresAt,
  user: t.user,
});

const DevLoginDto = z.object({ phone: z.string().min(5).max(32), name: z.string().trim().min(1).max(64) });
const NonceDto = z.object({ nonce: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/) });
const RefreshDto = z.object({ refreshToken: z.string().min(10).max(200).optional() });
const UpdateMeDto = z.object({ name: z.string().trim().min(1).max(64).optional(), locale: z.enum(LOCALES).optional() }).strict();

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('dev-login')
  @HttpCode(200)
  async devLogin(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!identityConfig().devLogin) throw new NotFoundException();
    const dto = parse(DevLoginDto, body);
    const phone = normalizePhone(dto.phone);
    if (!phone) throw Errors.validation({ field: 'phone' });
    const t = await this.auth.devLogin(phone, dto.name, meta(req));
    setAuthCookies(res, t);
    return tokenBody(t);
  }

  @Post('telegram/start')
  @HttpCode(200)
  async telegramStart() {
    const r = await this.auth.telegramStart();
    return { nonce: r.nonce, botUrl: r.botUrl, expiresAt: r.expiresAt };
  }

  @Post('telegram/verify')
  @HttpCode(200)
  async telegramVerify(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { nonce } = parse(NonceDto, body);
    const t = await this.auth.telegramVerify(nonce, meta(req));
    if (!t) return { status: 'pending' };
    setAuthCookies(res, t);
    return { status: 'ok', ...tokenBody(t) };
  }

  @Post('refresh')
  @HttpCode(200)
  async refresh(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const dto = parse(RefreshDto, body);
    let raw = dto.refreshToken;
    if (!raw) {
      raw = (req as any).cookies?.[COOKIE_REFRESH];
      if (raw) assertCsrf(req); // cookie-based refresh is a state change → double-submit check
    }
    if (!raw) throw new AppError('unauthorized', 401, 'Refresh token yo‘q');
    try {
      const t = await this.auth.refresh(raw, meta(req));
      setAuthCookies(res, t);
      return tokenBody(t);
    } catch (e) {
      if (e instanceof AppError && e.getStatus() === 401) clearAuthCookies(res);
      throw e;
    }
  }

  @Post('logout')
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async logout(@CurrentUser() user: AuthUser, @Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const dto = parse(RefreshDto, body);
    const raw = dto.refreshToken ?? (req as any).cookies?.[COOKIE_REFRESH];
    await this.auth.logout(user.id, (req as any).sessionFamilyId, raw, meta(req));
    clearAuthCookies(res);
    return { ok: true };
  }
}

/** Telegram Bot API webhook. Path: /api/v1/telegram/webhook */
@Controller('telegram')
export class TelegramWebhookController {
  constructor(private readonly auth: AuthService) {}

  @Post('webhook')
  @HttpCode(200)
  async webhook(@Headers('x-telegram-bot-api-secret-token') secret: string | undefined, @Body() update: unknown) {
    const expected = identityConfig().telegramWebhookSecret;
    if (!expected || typeof secret !== 'string' || !safeEqual(secret, expected)) {
      throw new AppError('forbidden', 403, 'Ruxsat yo‘q');
    }
    await this.auth.handleTelegramUpdate(update);
    return { ok: true };
  }
}

@Controller('users')
@UseGuards(AuthGuard)
export class UsersController {
  constructor(private readonly auth: AuthService) {}

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @Patch('me')
  update(@CurrentUser() user: AuthUser, @Body() body: unknown) {
    return this.auth.updateMe(user.id, parse(UpdateMeDto, body));
  }

  @Get('me/sessions')
  async sessions(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return { data: await this.auth.listSessions(user.id, (req as any).sessionFamilyId) };
  }
}
