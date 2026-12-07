/**
 * AUTH CONTRACT — owned by identity module. Other modules only import from here.
 *
 * Usage in a controller:
 *
 *   @UseGuards(AuthGuard, OrgGuard)
 *   @RequirePermission('market:order:create')
 *   @Post('orders')
 *   create(@CurrentUser() user: AuthUser, @CurrentOrg() org: OrgContext, @Body() dto) {}
 *
 * - AuthGuard: verifies access JWT (Bearer or cookie `chopon_at`), loads user, rejects blocked users.
 * - OrgGuard: reads X-Org-Id header, verifies membership + permission (from @RequirePermission), sets OrgContext.
 * - Money/asset-changing POSTs additionally use @Idempotent() (IdempotencyInterceptor, owned by ledger module).
 */
import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';

export interface AuthUser {
  id: string;
  name: string;
  roles: string[]; // global roles: user | admin | super_admin
}

export interface OrgContext {
  orgId: string;
  worldId: string;
  memberRole: 'owner' | 'manager' | 'accountant' | 'operator' | 'viewer';
}

export const PERMISSION_KEY = 'chopon:permission';
export const RequirePermission = (permission: string) => SetMetadata(PERMISSION_KEY, permission);

export const IDEMPOTENT_KEY = 'chopon:idempotent';
export const Idempotent = () => SetMetadata(IDEMPOTENT_KEY, true);

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});

export const CurrentOrg = createParamDecorator((_d: unknown, ctx: ExecutionContext): OrgContext => {
  return ctx.switchToHttp().getRequest().org;
});

/** Member role -> allowed permission prefixes (MVP matrix). */
export const MEMBER_ROLE_PERMISSIONS: Record<OrgContext['memberRole'], string[]> = {
  owner: ['*'],
  manager: ['inventory:', 'animals:', 'market:', 'logistics:', 'ledger:read', 'production:', 'analytics:'],
  accountant: ['ledger:', 'analytics:', 'inventory:read', 'market:read'],
  operator: ['inventory:', 'animals:', 'logistics:', 'market:read'],
  viewer: [':read'],
};
