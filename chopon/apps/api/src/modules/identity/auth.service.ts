import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { DbService } from '../../common/db/db.service';
import type { Tx } from '../../common/db/tx';
import { AppError, Errors } from '../../common/errors';
import {
  auditLogs, gameWorlds, loginNonces, organizationMembers, organizations, roles, sessions, userRoles, users,
} from '../../db/schema';
import { loadGlobalRoles } from './guards';
import { identityConfig } from './identity.config';
import { TELEGRAM_CLIENT, TelegramClient } from './telegram.client';
import { randomToken, sha256, signAccessToken } from './tokens';

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  accessExpiresIn: number;
  refreshExpiresAt: Date;
  familyId: string;
  user: { id: string; name: string; roles: string[] };
}

export interface ClientMeta {
  ip?: string;
  userAgent?: string;
}

export interface LoginIdentity {
  phone?: string | null;
  telegramId?: bigint | null;
  name: string;
}

export const LOCALES = ['uz', 'ru', 'en'] as const;

const unauthorized = (code: string, message: string) => new AppError(code, 401, message);

/** Normalizes a phone number to "+<digits>". Returns null if not plausible. */
export function normalizePhone(raw: string): string | null {
  const digits = String(raw).replace(/[\s\-()]/g, '').replace(/^\+/, '');
  if (!/^\d{7,15}$/.test(digits)) return null;
  return `+${digits}`;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly dbService: DbService,
    @Inject(TELEGRAM_CLIENT) private readonly telegram: TelegramClient,
  ) {}

  // ───────────── Login / register ─────────────

  /**
   * Finds the user by telegramId, then phone; creates it on first login (role 'user' + personal player org).
   * Does not touch ledger/money.
   */
  async loginOrRegister(identity: LoginIdentity, meta: ClientMeta, method: string): Promise<IssuedTokens> {
    const cfg = identityConfig();
    const { userId, created } = await this.dbService.tx(async (tx) => {
      let found: { id: string; status: string; telegramId: bigint | null; phone: string | null } | undefined;
      if (identity.telegramId != null) {
        [found] = await tx.select().from(users).where(eq(users.telegramId, identity.telegramId)).for('update');
      }
      if (!found && identity.phone) {
        [found] = await tx.select().from(users).where(eq(users.phone, identity.phone)).for('update');
      }
      if (found) {
        if (found.status === 'blocked') return { userId: found.id, created: false, blocked: true };
        // link missing identifiers
        const patch: Partial<typeof users.$inferInsert> = {};
        if (identity.telegramId != null && found.telegramId == null) patch.telegramId = identity.telegramId;
        if (identity.phone && !found.phone) patch.phone = identity.phone;
        if (Object.keys(patch).length) await tx.update(users).set(patch).where(eq(users.id, found.id));
        return { userId: found.id, created: false };
      }

      const [world] = await tx.select({ id: gameWorlds.id }).from(gameWorlds).where(eq(gameWorlds.code, cfg.worldCode));
      if (!world) {
        throw new AppError('world_not_found', 500, `O‘yin dunyosi topilmadi (“${cfg.worldCode}”). Seed ishga tushirilmagan`);
      }

      const [u] = await tx
        .insert(users)
        .values({ name: identity.name, phone: identity.phone ?? null, telegramId: identity.telegramId ?? null })
        .returning({ id: users.id });
      const roleId = await ensureRole(tx, 'user');
      await tx.insert(userRoles).values({ userId: u.id, roleId }).onConflictDoNothing();
      const [org] = await tx
        .insert(organizations)
        .values({ worldId: world.id, name: `${identity.name} xo‘jaligi`, kind: 'player' })
        .returning({ id: organizations.id });
      await tx.insert(organizationMembers).values({ orgId: org.id, userId: u.id, memberRole: 'owner' });
      await tx.insert(auditLogs).values({
        actorId: u.id, orgId: org.id, action: 'auth.register', targetType: 'user', targetId: u.id,
        data: { method, worldId: world.id }, ip: meta.ip ?? null,
      });
      return { userId: u.id, created: true };
    }).then((r) => {
      if ((r as any).blocked) throw new AppError('blocked', 403, 'Hisobingiz bloklangan');
      return r;
    }).catch(async (e) => {
      // Concurrent first login for the same phone/telegram id: unique violation -> retry as existing user.
      if ((e?.code ?? e?.cause?.code) === '23505') {
        return { userId: await this.findUserId(identity), created: false };
      }
      throw e;
    });

    const tokens = await this.issueSession(userId, meta);
    await this.audit(userId, 'auth.login', { method, created }, meta);
    return tokens;
  }

  private async findUserId(identity: LoginIdentity): Promise<string> {
    const db = this.dbService.db;
    let row: { id: string; status: string } | undefined;
    if (identity.telegramId != null) [row] = await db.select().from(users).where(eq(users.telegramId, identity.telegramId));
    if (!row && identity.phone) [row] = await db.select().from(users).where(eq(users.phone, identity.phone));
    if (!row) throw new AppError('internal_error', 500, 'Foydalanuvchini yaratib bo‘lmadi');
    if (row.status === 'blocked') throw new AppError('blocked', 403, 'Hisobingiz bloklangan');
    return row.id;
  }

  async devLogin(phone: string, name: string, meta: ClientMeta): Promise<IssuedTokens> {
    return this.loginOrRegister({ phone, name }, meta, 'dev');
  }

  // ───────────── Sessions / refresh ─────────────

  async issueSession(userId: string, meta: ClientMeta, familyId: string = randomUUID(), tx?: Tx): Promise<IssuedTokens> {
    const cfg = identityConfig();
    const db = tx ?? this.dbService.db;
    const [u] = await db.select({ id: users.id, name: users.name }).from(users).where(eq(users.id, userId));
    const userRolesList = await loadGlobalRolesTx(db, userId);
    const refreshToken = randomToken(32);
    const refreshExpiresAt = new Date(Date.now() + cfg.refreshTtlDays * 86_400_000);
    await db.insert(sessions).values({
      userId, familyId, refreshHash: sha256(refreshToken), expiresAt: refreshExpiresAt,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    });
    const accessToken = signAccessToken({ sub: userId, roles: userRolesList, fid: familyId });
    return {
      accessToken, refreshToken, accessExpiresIn: cfg.accessTtlSeconds, refreshExpiresAt, familyId,
      user: { id: u.id, name: u.name, roles: userRolesList },
    };
  }

  /** Rotates a refresh token. Reuse of a used token revokes the whole family (committed before throwing). */
  async refresh(rawToken: string, meta: ClientMeta): Promise<IssuedTokens> {
    if (!rawToken) throw unauthorized('unauthorized', 'Refresh token yo‘q');
    const hash = sha256(rawToken);
    const outcome = await this.dbService.tx(async (tx) => {
      const [s] = await tx.select().from(sessions).where(eq(sessions.refreshHash, hash)).for('update');
      if (!s) return { kind: 'invalid' as const };
      if (s.revokedAt) return { kind: 'revoked' as const };
      if (s.usedAt) {
        await tx.update(sessions).set({ revokedAt: new Date() })
          .where(and(eq(sessions.familyId, s.familyId), isNull(sessions.revokedAt)));
        await tx.insert(auditLogs).values({
          actorId: s.userId, action: 'auth.refresh_reuse', targetType: 'session_family', targetId: s.familyId,
          data: { sessionId: s.id, userAgent: meta.userAgent ?? null }, ip: meta.ip ?? null,
        });
        return { kind: 'reused' as const };
      }
      if (s.expiresAt.getTime() <= Date.now()) return { kind: 'expired' as const };
      const [u] = await tx.select({ status: users.status }).from(users).where(eq(users.id, s.userId));
      if (!u || u.status === 'blocked') return { kind: 'blocked' as const };

      await tx.update(sessions).set({ usedAt: new Date() }).where(eq(sessions.id, s.id));
      const tokens = await this.issueSession(s.userId, meta, s.familyId, tx);
      return { kind: 'ok' as const, tokens };
    });

    switch (outcome.kind) {
      case 'ok': return outcome.tokens;
      case 'reused': throw unauthorized('refresh_reused', 'Sessiya xavfsizlik sababli bekor qilindi, qayta kiring');
      case 'revoked': throw unauthorized('refresh_revoked', 'Sessiya bekor qilingan');
      case 'expired': throw unauthorized('refresh_expired', 'Sessiya muddati tugagan');
      case 'blocked': throw new AppError('blocked', 403, 'Hisobingiz bloklangan');
      default: throw unauthorized('unauthorized', 'Refresh token noto‘g‘ri');
    }
  }

  /** Revokes the session family of the current access token and/or of the given refresh token (only if owned by user). */
  async logout(userId: string, familyId: string | undefined, rawRefresh: string | undefined, meta: ClientMeta): Promise<void> {
    const families = new Set<string>();
    if (familyId) families.add(familyId);
    if (rawRefresh) {
      const [s] = await this.dbService.db.select({ familyId: sessions.familyId, userId: sessions.userId })
        .from(sessions).where(eq(sessions.refreshHash, sha256(rawRefresh)));
      if (s && s.userId === userId) families.add(s.familyId);
    }
    if (families.size) {
      await this.dbService.db.update(sessions).set({ revokedAt: new Date() }).where(and(
        eq(sessions.userId, userId), inArray(sessions.familyId, [...families]), isNull(sessions.revokedAt),
      ));
    }
    await this.audit(userId, 'auth.logout', { families: [...families] }, meta);
  }

  async listSessions(userId: string, currentFamilyId?: string) {
    const rows = await this.dbService.db.select({
      id: sessions.id, familyId: sessions.familyId, userAgent: sessions.userAgent,
      createdAt: sessions.createdAt, expiresAt: sessions.expiresAt,
    }).from(sessions).where(and(
      eq(sessions.userId, userId), isNull(sessions.usedAt), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date()),
    )).orderBy(desc(sessions.createdAt));
    return rows.map((r) => ({ ...r, current: !!currentFamilyId && r.familyId === currentFamilyId }));
  }

  // ───────────── Telegram ─────────────

  async telegramStart(): Promise<{ nonce: string; botUrl: string; expiresAt: Date }> {
    const cfg = identityConfig();
    const nonce = randomToken(24); // base64url, allowed in Telegram start payload (<=64 chars)
    const expiresAt = new Date(Date.now() + cfg.nonceTtlSeconds * 1000);
    await this.dbService.db.insert(loginNonces).values({ nonce, expiresAt });
    return { nonce, botUrl: `https://t.me/${cfg.telegramBotUsername}?start=${nonce}`, expiresAt };
  }

  /** Handles a Telegram update (secret already checked by controller). Never throws for bad payloads. */
  async handleTelegramUpdate(update: any): Promise<void> {
    const msg = update?.message;
    const from = msg?.from;
    const chatId = msg?.chat?.id;
    if (!msg || !from || typeof from.id !== 'number' || from.is_bot) return;
    const telegramId = BigInt(from.id);
    const fullName = [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || from.username || 'Fermer';
    const db = this.dbService.db;

    const text: string | undefined = typeof msg.text === 'string' ? msg.text.trim() : undefined;
    const startMatch = text?.match(/^\/start(?:@\w+)?\s+([A-Za-z0-9_-]{16,64})$/);
    if (startMatch) {
      const nonce = startMatch[1];
      const [n] = await db.select().from(loginNonces).where(eq(loginNonces.nonce, nonce));
      if (!n || n.verifiedAt || n.expiresAt.getTime() <= Date.now()) {
        await this.telegram.sendMessage(chatId, 'Havola eskirgan. Saytda qaytadan “Telegram orqali kirish” tugmasini bosing.');
        return;
      }
      // Known user with phone already linked -> verify immediately.
      const [existing] = await db.select().from(users).where(eq(users.telegramId, telegramId));
      if (existing?.phone) {
        await db.update(loginNonces).set({ telegramId, phone: existing.phone, name: existing.name, verifiedAt: new Date() })
          .where(and(eq(loginNonces.nonce, nonce), isNull(loginNonces.verifiedAt)));
        await this.telegram.sendMessage(chatId, 'Tasdiqlandi ✅ Saytga qayting.');
        return;
      }
      await db.update(loginNonces).set({ telegramId, name: fullName })
        .where(and(eq(loginNonces.nonce, nonce), isNull(loginNonces.verifiedAt)));
      await this.telegram.sendMessage(chatId, 'Kirishni tasdiqlash uchun telefon raqamingizni yuboring.', {
        keyboard: [[{ text: '📱 Telefon raqamni yuborish', request_contact: true }]],
        resize_keyboard: true,
        one_time_keyboard: true,
      });
      return;
    }

    const contact = msg.contact;
    if (contact) {
      // Only the user's own contact is accepted.
      if (typeof contact.user_id !== 'number' || contact.user_id !== from.id) {
        await this.telegram.sendMessage(chatId, 'Faqat o‘zingizning raqamingizni yuboring.');
        return;
      }
      const phone = normalizePhone(String(contact.phone_number ?? ''));
      if (!phone) return;
      const [n] = await db.select().from(loginNonces).where(and(
        eq(loginNonces.telegramId, telegramId), isNull(loginNonces.verifiedAt), gt(loginNonces.expiresAt, new Date()),
      )).orderBy(desc(loginNonces.createdAt)).limit(1);
      if (!n) {
        await this.telegram.sendMessage(chatId, 'Faol kirish so‘rovi topilmadi. Saytda qaytadan boshlang.');
        return;
      }
      const name = [contact.first_name, contact.last_name].filter(Boolean).join(' ').trim() || n.name || fullName;
      await db.update(loginNonces).set({ phone, name, verifiedAt: new Date() }).where(eq(loginNonces.nonce, n.nonce));
      await this.telegram.sendMessage(chatId, 'Tasdiqlandi ✅ Saytga qayting.', { remove_keyboard: true });
    }
  }

  /** Consumes a verified nonce and logs in. Returns null while still pending. */
  async telegramVerify(nonce: string, meta: ClientMeta): Promise<IssuedTokens | null> {
    const claimed = await this.dbService.tx(async (tx) => {
      const [n] = await tx.select().from(loginNonces).where(eq(loginNonces.nonce, nonce)).for('update');
      if (!n || n.expiresAt.getTime() <= Date.now()) return { kind: 'expired' as const };
      if (!n.verifiedAt || n.telegramId == null || !n.phone) return { kind: 'pending' as const };
      await tx.delete(loginNonces).where(eq(loginNonces.nonce, nonce)); // single use
      return { kind: 'ok' as const, n };
    });
    if (claimed.kind === 'pending') return null;
    if (claimed.kind === 'expired') throw new AppError('nonce_expired', 410, 'Kirish so‘rovi eskirgan, qaytadan boshlang');
    const n = claimed.n;
    return this.loginOrRegister({ telegramId: n.telegramId, phone: n.phone, name: n.name || 'Fermer' }, meta, 'telegram');
  }

  // ───────────── Profile ─────────────

  async me(userId: string) {
    const db = this.dbService.db;
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    if (!u) throw Errors.notFound('Foydalanuvchi');
    const orgs = await db.select({
      id: organizations.id, name: organizations.name, kind: organizations.kind,
      memberRole: organizationMembers.memberRole, worldId: organizations.worldId,
    }).from(organizationMembers)
      .innerJoin(organizations, eq(organizations.id, organizationMembers.orgId))
      .where(eq(organizationMembers.userId, userId))
      .orderBy(organizationMembers.createdAt);
    return {
      id: u.id, name: u.name, phone: u.phone, locale: u.locale,
      roles: await loadGlobalRoles(this.dbService, userId), organizations: orgs,
    };
  }

  async updateMe(userId: string, patch: { name?: string; locale?: (typeof LOCALES)[number] }) {
    if (patch.name !== undefined || patch.locale !== undefined) {
      await this.dbService.db.update(users).set(patch).where(eq(users.id, userId));
    }
    return this.me(userId);
  }

  private async audit(actorId: string | null, action: string, data: Record<string, unknown>, meta: ClientMeta) {
    await this.dbService.db.insert(auditLogs).values({
      actorId, action, targetType: 'user', targetId: actorId, data, ip: meta.ip ?? null,
    });
  }
}

async function ensureRole(tx: Tx, code: string): Promise<string> {
  await tx.insert(roles).values({ code }).onConflictDoNothing();
  const [r] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.code, code));
  return r.id;
}

async function loadGlobalRolesTx(db: Pick<Tx, 'select'>, userId: string): Promise<string[]> {
  const rows = await db.select({ code: roles.code }).from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId)).where(eq(userRoles.userId, userId));
  return rows.map((r) => r.code).sort();
}
