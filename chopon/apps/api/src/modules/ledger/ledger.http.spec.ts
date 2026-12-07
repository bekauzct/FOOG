import '../../common/http/bigint-json';
import { Body, Controller, ExecutionContext, HttpCode, INestApplication, Inject, Post, UseGuards } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { closeTestPool, resetDb } from '../../../test/helpers/db';
import { CurrentOrg, Idempotent, OrgContext } from '../../common/auth/auth.contract';
import { DbModule, DbService } from '../../common/db/db.service';
import { AllExceptionsFilter } from '../../common/http/all-exceptions.filter';
import { AuthGuard, OrgGuard } from '../identity/guards';
import { IdempotencyInterceptor } from './idempotency.interceptor';
import { LEDGER_API, LedgerApi } from './ledger.contract';
import { LedgerModule } from './ledger.module';
import { createWorldWithOrgs } from './ledger.test-helpers';

const USER = '11111111-1111-4111-8111-111111111111';
let worldId: string;
let A: string;
let B: string;
let executions = 0;

@Controller('test')
@UseGuards(AuthGuard, OrgGuard)
class TestPayController {
  constructor(@Inject(LEDGER_API) private readonly ledger: LedgerApi, private readonly dbs: DbService) {}

  @Post('pay')
  @Idempotent()
  async pay(@CurrentOrg() org: OrgContext, @Body() body: { amount: string }) {
    executions++;
    const amount = BigInt(body.amount);
    const e = await this.dbs.tx((tx) =>
      this.ledger.post(tx, {
        worldId: org.worldId,
        txType: 'test_pay',
        idempotencyKey: `test:${executions}:${Math.random()}`,
        postings: [
          { account: { system: 'mint' }, amount: -amount },
          { account: { orgId: org.orgId, code: 'cash' }, amount },
        ],
      }),
    );
    return { entryId: e.id, amount, execution: executions };
  }

  @Post('fail')
  @Idempotent()
  @HttpCode(200)
  async fail() {
    executions++;
    throw new Error('boom');
  }
}

const fakeAuth = {
  canActivate: (ctx: ExecutionContext) => {
    const req = ctx.switchToHttp().getRequest();
    req.user = { id: req.headers['x-test-user'] ?? USER, name: 't', roles: ['user'] };
    return true;
  },
};
const fakeOrg = {
  canActivate: (ctx: ExecutionContext) => {
    const req = ctx.switchToHttp().getRequest();
    req.org = { orgId: req.headers['x-org-id'], worldId, memberRole: 'owner' };
    return true;
  },
};

let app: INestApplication;
let dbs: DbService;

beforeAll(async () => {
  const mod = await Test.createTestingModule({
    imports: [DbModule, LedgerModule],
    controllers: [TestPayController],
    providers: [{ provide: APP_INTERCEPTOR, useExisting: IdempotencyInterceptor }],
  })
    .overrideGuard(AuthGuard)
    .useValue(fakeAuth)
    .overrideGuard(OrgGuard)
    .useValue(fakeOrg)
    .compile();
  app = mod.createNestApplication();
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  dbs = app.get(DbService);
});
afterAll(async () => {
  await app.close();
  await closeTestPool();
});
beforeEach(async () => {
  await resetDb();
  executions = 0;
  ({ worldId, orgIds: [A, B] } = await createWorldWithOrgs(dbs, 2));
});

const pay = (key: string | null, amount: string, org = A) => {
  const r = request(app.getHttpServer()).post('/test/pay').set('X-Org-Id', org);
  if (key) r.set('Idempotency-Key', key);
  return r.send({ amount });
};

describe('IdempotencyInterceptor', () => {
  it('missing key -> 428', async () => {
    const r = await pay(null, '100');
    expect(r.status).toBe(428);
    expect(r.body.error.code).toBe('idempotency_key_required');
    expect(executions).toBe(0);
  });

  it('replay returns identical status + body without a second execution', async () => {
    const r1 = await pay('k-1', '100');
    expect(r1.status).toBe(201);
    expect(r1.body.amount).toBe('100');
    const r2 = await pay('k-1', '100');
    expect(r2.status).toBe(201);
    expect(r2.body).toEqual(r1.body);
    expect(r2.headers['idempotent-replayed']).toBe('true');
    expect(executions).toBe(1);
    const n = await dbs.pool.query(`SELECT COUNT(*)::int AS n FROM journal_entries`);
    expect(n.rows[0].n).toBe(1);
  });

  it('same key, different body -> 409 idempotency_conflict; different user is a separate scope', async () => {
    await pay('k-2', '100');
    const r = await pay('k-2', '999');
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('idempotency_conflict');
    const other = await pay('k-2', '100', B);
    expect(other.status).toBe(409); // X-Org-Id is part of the hash
    const otherUser = await request(app.getHttpServer())
      .post('/test/pay')
      .set('X-Org-Id', A)
      .set('X-Test-User', '22222222-2222-4222-8222-222222222222')
      .set('Idempotency-Key', 'k-2')
      .send({ amount: '100' });
    expect(otherUser.status).toBe(201);
    expect(executions).toBe(2);
  });

  it('concurrent duplicates: one executes, the rest get 409 request_in_progress or the replay', async () => {
    const rs = await Promise.all(Array.from({ length: 10 }, () => pay('k-3', '5')));
    expect(executions).toBe(1);
    for (const r of rs) {
      if (r.status !== 201) {
        expect(r.status).toBe(409);
        expect(r.body.error.code).toBe('request_in_progress');
      }
    }
  });

  it('failed handler releases the key so the client may retry', async () => {
    const f = () => request(app.getHttpServer()).post('/test/fail').set('X-Org-Id', A).set('Idempotency-Key', 'k-4').send({});
    expect((await f()).status).toBe(500);
    expect((await f()).status).toBe(500);
    expect(executions).toBe(2);
    const n = await dbs.pool.query(`SELECT COUNT(*)::int AS n FROM idempotency_keys`);
    expect(n.rows[0].n).toBe(0);
  });
});

describe('LedgerController', () => {
  it('GET /wallets, /transactions (paginated), /transactions/:id with org scoping', async () => {
    const empty = await request(app.getHttpServer()).get('/wallets').set('X-Org-Id', A);
    expect(empty.status).toBe(200);
    expect(empty.body.data.cash).toBe('0');

    for (let i = 0; i < 5; i++) await pay(`w-${i}`, String(100 + i));
    await pay('b-1', '777', B);

    const w = await request(app.getHttpServer()).get('/wallets').set('X-Org-Id', A);
    expect(w.body.data.cash).toBe(String(100 + 101 + 102 + 103 + 104));
    expect(w.body.data.accounts).toEqual([expect.objectContaining({ code: 'cash', type: 'asset', balance: '510' })]);

    const p1 = await request(app.getHttpServer()).get('/transactions?limit=2').set('X-Org-Id', A);
    expect(p1.status).toBe(200);
    expect(p1.body.data).toHaveLength(2);
    expect(p1.body.data[0].postings).toEqual([expect.objectContaining({ code: 'cash' })]);
    const seen = [...p1.body.data.map((d: any) => d.id)];
    let cursor = p1.body.page.nextCursor;
    while (cursor) {
      const p = await request(app.getHttpServer()).get(`/transactions?limit=2&cursor=${cursor}`).set('X-Org-Id', A);
      seen.push(...p.body.data.map((d: any) => d.id));
      cursor = p.body.page.nextCursor;
    }
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);

    const typed = await request(app.getHttpServer()).get('/transactions?type=nope').set('X-Org-Id', A);
    expect(typed.body.data).toEqual([]);

    const bTx = await request(app.getHttpServer()).get('/transactions').set('X-Org-Id', B);
    expect(bTx.body.data).toHaveLength(1);
    const bId = bTx.body.data[0].id;
    expect((await request(app.getHttpServer()).get(`/transactions/${bId}`).set('X-Org-Id', B)).body.data.netAmount).toBe('777');
    expect((await request(app.getHttpServer()).get(`/transactions/${bId}`).set('X-Org-Id', A)).status).toBe(404);
    expect((await request(app.getHttpServer()).get(`/transactions/not-a-uuid`).set('X-Org-Id', A)).status).toBe(404);
    expect((await request(app.getHttpServer()).get(`/transactions?cursor=garbage`).set('X-Org-Id', A)).status).toBe(400);
  });
});
