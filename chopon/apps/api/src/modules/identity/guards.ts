/**
 * Guards implementing common/auth/auth.contract.ts.
 * Self-contained: they depend only on the global DbService and Nest's Reflector, so any module can use
 * `@UseGuards(AuthGuard, OrgGuard)` without importing IdentityModule.
 */
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { and, eq } from 'drizzle-orm';
import { timingSafeEqual } from 'crypto';
import { AuthUser, MEMBER_ROLE_PERMISSIONS, OrgContext, PERMISSION_KEY } from '../../common/auth/auth.contract';
import { DbService } from '../../common/db/db.service';
import { AppError, Errors } from '../../common/errors';
import { organizationMembers, organizations, roles, userRoles, users } from '../../db/schema';
import { COOKIE_ACCESS, COOKIE_CSRF } from './identity.config';
import { verifyAccessToken } from './tokens';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (s: unknown): s is string => typeof s === 'string' && UUID_RE.test(s);

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Double-submit CSRF check: header X-CSRF-Token must equal cookie chopon_csrf. */
export function assertCsrf(req: any): void {
  const header = req.headers?.['x-csrf-token'];
  const cookie = req.cookies?.[COOKIE_CSRF];
  if (typeof header !== 'string' || typeof cookie !== 'string' || !header || !safeEqual(header, cookie)) {
    throw new AppError('csrf_failed', 403, 'CSRF tekshiruvi muvaffaqiyatsiz');
  }
}

/** Permission matcher for MEMBER_ROLE_PERMISSIONS entries: '*', 'prefix:' , ':suffix', or exact/parent. */
export function memberCan(role: OrgContext['memberRole'], permission: string): boolean {
  const allowed = MEMBER_ROLE_PERMISSIONS[role];
  if (!allowed) return false;
  return allowed.some((p) => {
    if (p === '*') return true;
    if (p.startsWith(':')) return permission.endsWith(p);
    if (p.endsWith(':')) return permission.startsWith(p);
    return permission === p || permission.startsWith(`${p}:`);
  });
}

export async function loadGlobalRoles(dbService: DbService, userId: string): Promise<string[]> {
  const rows = await dbService.db
    .select({ code: roles.code })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(eq(userRoles.userId, userId));
  return rows.map((r) => r.code).sort();
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly dbService: DbService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    let token: string | undefined;
    let viaCookie = false;
    const authz = req.headers?.authorization;
    if (typeof authz === 'string' && /^Bearer\s+/i.test(authz)) {
      token = authz.replace(/^Bearer\s+/i, '').trim();
    } else if (typeof req.cookies?.[COOKIE_ACCESS] === 'string' && req.cookies[COOKIE_ACCESS]) {
      token = req.cookies[COOKIE_ACCESS];
      viaCookie = true;
    }
    if (!token) throw new AppError('unauthorized', 401, 'Avtorizatsiya talab qilinadi');

    const claims = verifyAccessToken(token);
    if (!isUuid(claims.sub)) throw new AppError('unauthorized', 401, 'Avtorizatsiya talab qilinadi');

    if (viaCookie && !SAFE_METHODS.has(String(req.method).toUpperCase())) assertCsrf(req);

    const [u] = await this.dbService.db
      .select({ id: users.id, name: users.name, status: users.status })
      .from(users)
      .where(eq(users.id, claims.sub));
    if (!u) throw new AppError('unauthorized', 401, 'Avtorizatsiya talab qilinadi');
    if (u.status === 'blocked') throw new AppError('blocked', 403, 'Hisobingiz bloklangan');

    const user: AuthUser = { id: u.id, name: u.name, roles: await loadGlobalRoles(this.dbService, u.id) };
    req.user = user;
    req.sessionFamilyId = claims.fid;
    return true;
  }
}

@Injectable()
export class OrgGuard implements CanActivate {
  constructor(private readonly dbService: DbService, private readonly reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const user: AuthUser | undefined = req.user;
    if (!user) throw new AppError('unauthorized', 401, 'Avtorizatsiya talab qilinadi');

    const orgId = req.headers?.['x-org-id'];
    if (!isUuid(orgId)) throw Errors.orgAccessDenied();

    const [m] = await this.dbService.db
      .select({ memberRole: organizationMembers.memberRole, worldId: organizations.worldId })
      .from(organizationMembers)
      .innerJoin(organizations, eq(organizations.id, organizationMembers.orgId))
      .where(and(eq(organizationMembers.orgId, orgId), eq(organizationMembers.userId, user.id)));
    if (!m) throw Errors.orgAccessDenied();

    const memberRole = m.memberRole as OrgContext['memberRole'];
    const permission = this.reflector.getAllAndOverride<string | undefined>(PERMISSION_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (permission && !memberCan(memberRole, permission)) throw Errors.orgAccessDenied();

    const org: OrgContext = { orgId, worldId: m.worldId, memberRole };
    req.org = org;
    return true;
  }
}

@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (!user) throw new AppError('unauthorized', 401, 'Avtorizatsiya talab qilinadi');
    if (!user.roles.includes('admin') && !user.roles.includes('super_admin')) throw Errors.forbidden();
    return true;
  }
}
