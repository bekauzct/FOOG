import '../../common/http/bigint-json';
import { Controller, Get, INestApplication, Module, Post, UseGuards } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import * as jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthUser, CurrentOrg, CurrentUser, OrgContext, RequirePermission } from '../../common/auth/auth.contract';
import { DbModule, DbService } from '../../common/db/db.service';
import { AllExceptionsFilter } from '../../common/http/all-exceptions.filter';
import { closeTestPool, resetDb, testPool } from '../../../test/helpers/db';
import { createTestUser } from '../../../test/helpers/auth';
import { AdminGuard, AuthGuard, memberCan, OrgGuard } from './guards';
import { IdentityModule } from './identity.module';
import { TELEGRAM_CLIENT } from './telegram.client';

@Controller('probe')
class ProbeController {
  @Get('me')
  @UseGuards(AuthGuard)
  me(@CurrentUser() u: AuthUser) {
    return u;
  }

  @Post('write')
  @UseGuards(AuthGuard)
  write() {
    return { ok: true };
  }

  @Get('inv')
  @UseGuards(AuthGuard, OrgGuard)
  @RequirePermission('inventory:read')
  inv(@CurrentOrg() org: OrgContext) {
    return org;
  }

  @Post('inv')
  @UseGuards(AuthGuard, OrgGuard)
  @RequirePermission('inventory:consume')
  consume(@CurrentOrg() org: OrgContext) {
    return org;
  }

  @Get('admin')
  @UseGuards(AuthGuard, AdminGuard)
  admin() {
    return { ok: true };
  }
}

// Probe module does NOT import IdentityModule: proves guards are self-contained.
@Module({ controllers: [ProbeController] })
class ProbeModule {}

const tg = { sendMessage: vi.fn(async () => undefined) };

function cookies(res: request.Response): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  for (const c of raw ?? []) {
    const [kv] = c.split(';');
    const i = kv.indexOf('=');
    out[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
  }
  return out;
}

describe('identity', () => {
  let app: INestApplication;
  let http: any;
  let db: DbService;
  const pool = () => testPool();

  beforeAll(async () => {
    process.env.TELEGRAM_WEBHOOK_SECRET = 'whsec-test';
    process.env.TELEGRAM_BOT_USERNAME = 'chopon_test_bot';
    const mod = await Test.createTestingModule({ imports: [DbModule, IdentityModule, ProbeModule] })
      .overrideProvider(TELEGRAM_CLIENT).useValue(tg)
      .compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    http = app.getHttpServer();
    db = app.get(DbService);
  });

  afterAll(async () => {
    await app?.close();
    await closeTestPool();
  });

  beforeEach(async () => {
    await resetDb();
    process.env.AUTH_DEV_LOGIN = 'true';
    await pool().query(`INSERT INTO game_worlds (code, name) VALUES ('main', 'Main')`);
    tg.sendMessage.mockClear();
  });

  const devLogin = (phone = '+998901112233', name = 'Ali') =>
    request(http).post('/api/v1/auth/dev-login').send({ phone, name });

  it('dev-login registers user with role, personal org (owner); second login is idempotent', async () => {
    const r1 = await devLogin().expect(200);
    expect(r1.body.accessToken).toBeTruthy();
    expect(r1.body.refreshToken).toBeTruthy();
    expect(r1.body.user.roles).toEqual(['user']);
    const c = cookies(r1);
    expect(c.chopon_at).toBe(r1.body.accessToken);
    expect(c.chopon_rt).toBe(r1.body.refreshToken);
    expect(c.chopon_csrf).toBeTruthy();

    const me = await request(http).get('/api/v1/users/me').set('Authorization', `Bearer ${r1.body.accessToken}`).expect(200);
    expect(me.body).toMatchObject({ name: 'Ali', phone: '+998901112233', locale: 'uz', roles: ['user'] });
    expect(me.body.organizations).toHaveLength(1);
    expect(me.body.organizations[0]).toMatchObject({ kind: 'player', memberRole: 'owner' });

    const r2 = await devLogin('998 90 111 22 33', 'Other').expect(200);
    expect(r2.body.user.id).toBe(r1.body.user.id);
    const counts = await pool().query(
      `SELECT (SELECT count(*) FROM users) u, (SELECT count(*) FROM organizations) o, (SELECT count(*) FROM organization_members) m,
              (SELECT count(*) FROM user_roles) ur, (SELECT count(*) FROM audit_logs WHERE action='auth.login') l`);
    expect(counts.rows[0]).toMatchObject({ u: '1', o: '1', m: '1', ur: '1', l: '2' });

    const patched = await request(http).patch('/api/v1/users/me').set('Authorization', `Bearer ${r1.body.accessToken}`)
      .send({ name: 'Ali Valiyev', locale: 'ru' }).expect(200);
    expect(patched.body).toMatchObject({ name: 'Ali Valiyev', locale: 'ru' });
    await request(http).patch('/api/v1/users/me').set('Authorization', `Bearer ${r1.body.accessToken}`)
      .send({ locale: 'de' }).expect(400);

    const sess = await request(http).get('/api/v1/users/me/sessions').set('Authorization', `Bearer ${r2.body.accessToken}`).expect(200);
    expect(sess.body.data).toHaveLength(2);
    expect(sess.body.data.filter((s: any) => s.current)).toHaveLength(1);
  });

  it('dev-login is 404 when AUTH_DEV_LOGIN is not true; missing world is a clear 500', async () => {
    process.env.AUTH_DEV_LOGIN = 'false';
    const r = await devLogin().expect(404);
    expect(r.body.error.code).toBe('not_found');
    process.env.AUTH_DEV_LOGIN = 'true';
    await pool().query(`DELETE FROM game_worlds`);
    const r2 = await devLogin().expect(500);
    expect(r2.body.error.code).toBe('world_not_found');
  });

  it('refresh rotates; reusing an old refresh token revokes the whole family', async () => {
    const login = await devLogin().expect(200);
    const rt1 = login.body.refreshToken;
    const r2 = await request(http).post('/api/v1/auth/refresh').send({ refreshToken: rt1 }).expect(200);
    const rt2 = r2.body.refreshToken;
    expect(rt2).not.toBe(rt1);
    const r3 = await request(http).post('/api/v1/auth/refresh').send({ refreshToken: rt2 }).expect(200);
    const rt3 = r3.body.refreshToken;

    // reuse rt1 -> family revoked
    const reuse = await request(http).post('/api/v1/auth/refresh').send({ refreshToken: rt1 }).expect(401);
    expect(reuse.body.error.code).toBe('refresh_reused');
    const fresh = await request(http).post('/api/v1/auth/refresh').send({ refreshToken: rt3 }).expect(401);
    expect(fresh.body.error.code).toBe('refresh_revoked');

    const { rows } = await pool().query(`SELECT count(*) FILTER (WHERE revoked_at IS NULL) open, count(*) total FROM sessions`);
    expect(rows[0]).toEqual({ open: '0', total: '3' });
    const audit = await pool().query(`SELECT count(*) FROM audit_logs WHERE action='auth.refresh_reuse'`);
    expect(audit.rows[0].count).toBe('1');

    await request(http).post('/api/v1/auth/refresh').send({ refreshToken: 'nonexistent-token-xxxx' }).expect(401);
  });

  it('cookie refresh requires CSRF; logout revokes family', async () => {
    const login = await devLogin().expect(200);
    const c = cookies(login);
    const cookieHdr = `chopon_rt=${c.chopon_rt}; chopon_csrf=${c.chopon_csrf}`;
    const bad = await request(http).post('/api/v1/auth/refresh').set('Cookie', cookieHdr).expect(403);
    expect(bad.body.error.code).toBe('csrf_failed');
    const ok = await request(http).post('/api/v1/auth/refresh').set('Cookie', cookieHdr).set('X-CSRF-Token', c.chopon_csrf).expect(200);

    await request(http).post('/api/v1/auth/logout').set('Authorization', `Bearer ${ok.body.accessToken}`).send({}).expect(200);
    const after = await request(http).post('/api/v1/auth/refresh').send({ refreshToken: ok.body.refreshToken }).expect(401);
    expect(after.body.error.code).toBe('refresh_revoked');
    const audit = await pool().query(`SELECT count(*) FROM audit_logs WHERE action='auth.logout'`);
    expect(audit.rows[0].count).toBe('1');
  });

  it('expired / invalid / missing access token -> 401', async () => {
    const u = await createTestUser(db);
    await request(http).get('/api/v1/probe/me').set('Authorization', `Bearer ${u.accessToken}`).expect(200);
    const expired = jwt.sign({ roles: ['user'] }, process.env.JWT_SECRET!, { subject: u.userId, expiresIn: -10 });
    const r = await request(http).get('/api/v1/probe/me').set('Authorization', `Bearer ${expired}`).expect(401);
    expect(r.body.error.code).toBe('token_expired');
    const forged = jwt.sign({ roles: ['admin'] }, 'wrong-secret-wrong-secret-wrong-secret', { subject: u.userId });
    expect((await request(http).get('/api/v1/probe/me').set('Authorization', `Bearer ${forged}`).expect(401)).body.error.code)
      .toBe('unauthorized');
    const none = jwt.sign({ sub: u.userId }, '', { algorithm: 'none' } as any);
    await request(http).get('/api/v1/probe/me').set('Authorization', `Bearer ${none}`).expect(401);
    await request(http).get('/api/v1/probe/me').expect(401);
  });

  it('CSRF required for cookie-authenticated POST, not for GET or Bearer', async () => {
    const login = await devLogin().expect(200);
    const c = cookies(login);
    const ck = `chopon_at=${c.chopon_at}; chopon_csrf=${c.chopon_csrf}`;
    await request(http).get('/api/v1/probe/me').set('Cookie', ck).expect(200);
    const r = await request(http).post('/api/v1/probe/write').set('Cookie', ck).expect(403);
    expect(r.body.error.code).toBe('csrf_failed');
    await request(http).post('/api/v1/probe/write').set('Cookie', ck).set('X-CSRF-Token', 'wrong').expect(403);
    await request(http).post('/api/v1/probe/write').set('Cookie', ck).set('X-CSRF-Token', c.chopon_csrf).expect(201);
    await request(http).post('/api/v1/probe/write').set('Authorization', `Bearer ${login.body.accessToken}`).expect(201);
  });

  it('OrgGuard: denies non-member, denies viewer write, allows viewer read, sets OrgContext', async () => {
    const owner = await createTestUser(db, { phone: '+998900000001' });
    const stranger = await createTestUser(db, { phone: '+998900000002' });
    const viewer = await createTestUser(db, { phone: '+998900000003' });
    await pool().query(`INSERT INTO organization_members (org_id, user_id, member_role) VALUES ($1, $2, 'viewer')`, [owner.orgId, viewer.userId]);

    const ok = await request(http).post('/api/v1/probe/inv').set('Authorization', `Bearer ${owner.accessToken}`).set('X-Org-Id', owner.orgId).expect(201);
    expect(ok.body).toEqual({ orgId: owner.orgId, worldId: owner.worldId, memberRole: 'owner' });

    const r = await request(http).get('/api/v1/probe/inv').set('Authorization', `Bearer ${stranger.accessToken}`).set('X-Org-Id', owner.orgId).expect(403);
    expect(r.body.error.code).toBe('org_access_denied');
    await request(http).get('/api/v1/probe/inv').set('Authorization', `Bearer ${owner.accessToken}`).expect(403);
    await request(http).get('/api/v1/probe/inv').set('Authorization', `Bearer ${owner.accessToken}`).set('X-Org-Id', 'not-a-uuid').expect(403);

    const vr = await request(http).get('/api/v1/probe/inv').set('Authorization', `Bearer ${viewer.accessToken}`).set('X-Org-Id', owner.orgId).expect(200);
    expect(vr.body.memberRole).toBe('viewer');
    const vw = await request(http).post('/api/v1/probe/inv').set('Authorization', `Bearer ${viewer.accessToken}`).set('X-Org-Id', owner.orgId).expect(403);
    expect(vw.body.error.code).toBe('org_access_denied');
  });

  it('memberCan matrix', () => {
    expect(memberCan('owner', 'anything:at:all')).toBe(true);
    expect(memberCan('manager', 'market:order:create')).toBe(true);
    expect(memberCan('manager', 'ledger:read')).toBe(true);
    expect(memberCan('manager', 'ledger:transfer')).toBe(false);
    expect(memberCan('accountant', 'inventory:read')).toBe(true);
    expect(memberCan('accountant', 'inventory:consume')).toBe(false);
    expect(memberCan('operator', 'market:order:create')).toBe(false);
    expect(memberCan('viewer', 'ledger:read')).toBe(true);
    expect(memberCan('viewer', 'org:members:manage')).toBe(false);
  });

  it('AdminGuard requires admin|super_admin', async () => {
    const u = await createTestUser(db);
    const a = await createTestUser(db, { roles: ['admin'] });
    await request(http).get('/api/v1/probe/admin').set('Authorization', `Bearer ${u.accessToken}`).expect(403);
    await request(http).get('/api/v1/probe/admin').set('Authorization', `Bearer ${a.accessToken}`).expect(200);
  });

  it('blocked user gets 403 on guarded routes and login', async () => {
    const login = await devLogin().expect(200);
    await pool().query(`UPDATE users SET status='blocked'`);
    const r = await request(http).get('/api/v1/users/me').set('Authorization', `Bearer ${login.body.accessToken}`).expect(403);
    expect(r.body.error.code).toBe('blocked');
    expect((await devLogin().expect(403)).body.error.code).toBe('blocked');
    expect((await request(http).post('/api/v1/auth/refresh').send({ refreshToken: login.body.refreshToken }).expect(403)).body.error.code)
      .toBe('blocked');
  });

  it('telegram flow: secret check, /start nonce, own contact only, verify issues tokens', async () => {
    const start = await request(http).post('/api/v1/auth/telegram/start').expect(200);
    const { nonce, botUrl } = start.body;
    expect(botUrl).toBe(`https://t.me/chopon_test_bot?start=${nonce}`);

    expect((await request(http).post('/api/v1/auth/telegram/verify').send({ nonce }).expect(200)).body).toEqual({ status: 'pending' });

    const from = { id: 555000111, is_bot: false, first_name: 'Bobur' };
    const startUpdate = { update_id: 1, message: { message_id: 1, from, chat: { id: from.id }, text: `/start ${nonce}` } };
    await request(http).post('/api/v1/telegram/webhook').send(startUpdate).expect(403);
    await request(http).post('/api/v1/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', 'nope').send(startUpdate).expect(403);
    await request(http).post('/api/v1/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', 'whsec-test').send(startUpdate).expect(200);
    expect(tg.sendMessage).toHaveBeenCalledTimes(1);
    expect((tg.sendMessage.mock.calls[0] as any[])[2]).toMatchObject({ keyboard: [[{ request_contact: true }]] });

    // someone else's contact is rejected
    await request(http).post('/api/v1/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', 'whsec-test').send({
      update_id: 2, message: { message_id: 2, from, chat: { id: from.id }, contact: { phone_number: '998909999999', first_name: 'X', user_id: 42 } },
    }).expect(200);
    expect((await request(http).post('/api/v1/auth/telegram/verify').send({ nonce }).expect(200)).body.status).toBe('pending');

    await request(http).post('/api/v1/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', 'whsec-test').send({
      update_id: 3, message: { message_id: 3, from, chat: { id: from.id }, contact: { phone_number: '998901234567', first_name: 'Bobur', last_name: 'T', user_id: from.id } },
    }).expect(200);

    const v = await request(http).post('/api/v1/auth/telegram/verify').send({ nonce }).expect(200);
    expect(v.body.status).toBe('ok');
    expect(v.body.accessToken).toBeTruthy();
    expect(cookies(v).chopon_at).toBe(v.body.accessToken);
    const me = await request(http).get('/api/v1/users/me').set('Authorization', `Bearer ${v.body.accessToken}`).expect(200);
    expect(me.body).toMatchObject({ phone: '+998901234567', name: 'Bobur T' });
    const { rows } = await pool().query(`SELECT telegram_id FROM users`);
    expect(rows[0].telegram_id).toBe('555000111');

    // nonce is single-use
    expect((await request(http).post('/api/v1/auth/telegram/verify').send({ nonce }).expect(410)).body.error.code).toBe('nonce_expired');

    // returning telegram user: verified on /start without contact, same user
    const s2 = await request(http).post('/api/v1/auth/telegram/start').expect(200);
    await request(http).post('/api/v1/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', 'whsec-test')
      .send({ update_id: 4, message: { message_id: 4, from, chat: { id: from.id }, text: `/start ${s2.body.nonce}` } }).expect(200);
    const v2 = await request(http).post('/api/v1/auth/telegram/verify').send({ nonce: s2.body.nonce }).expect(200);
    expect(v2.body.user.id).toBe(me.body.id);
  });
});
