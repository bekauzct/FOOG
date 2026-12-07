import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash } from 'crypto';
import { sql } from 'drizzle-orm';
import { from, Observable, of, throwError } from 'rxjs';
import { catchError, mergeMap, switchMap } from 'rxjs/operators';
import { IDEMPOTENT_KEY } from '../../common/auth/auth.contract';
import { DbService } from '../../common/db/db.service';
import { AppError, Errors } from '../../common/errors';
import { jsonSafe } from '../../common/events/outbox';

const MAX_KEY_LEN = 200;

type Begin = { kind: 'fresh'; userId: string; key: string } | { kind: 'replay'; code: number; body: unknown };

/**
 * Enforces the Idempotency-Key contract (API.md §1.2) on handlers marked with @Idempotent().
 * Register globally (APP_INTERCEPTOR) or per controller; it is a no-op for unmarked handlers.
 * Runs after guards, so req.user is available (scope = user id).
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly dbService: DbService,
  ) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (ctx.getType() !== 'http') return next.handle();
    const marked = this.reflector.getAllAndOverride<boolean>(IDEMPOTENT_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!marked) return next.handle();

    const req = ctx.switchToHttp().getRequest();
    const res = ctx.switchToHttp().getResponse();

    return from(this.begin(req)).pipe(
      switchMap((b) => {
        if (b.kind === 'replay') {
          res.status(b.code);
          res.setHeader?.('Idempotent-Replayed', 'true');
          return of(b.body);
        }
        return next.handle().pipe(
          mergeMap(async (body) => {
            const code = Number(res.statusCode) || 200;
            const safe = body === undefined ? null : jsonSafe(body);
            await this.dbService.pool.query(
              `UPDATE idempotency_keys SET status = 'done', response_code = $3, response_body = $4::jsonb
               WHERE user_id = $1 AND key = $2`,
              [b.userId, b.key, code, JSON.stringify(safe)],
            );
            return body;
          }),
          catchError((err) =>
            from(
              this.dbService.pool
                .query(`DELETE FROM idempotency_keys WHERE user_id = $1 AND key = $2 AND status = 'in_progress'`, [b.userId, b.key])
                .catch(() => undefined),
            ).pipe(switchMap(() => throwError(() => err))),
          ),
        );
      }),
    );
  }

  static requestHash(req: any): string {
    const orgId = req.headers?.['x-org-id'] ?? '';
    const body = req.body === undefined ? '' : JSON.stringify(jsonSafe(req.body));
    return createHash('sha256')
      .update(`${String(req.method).toUpperCase()}\n${req.originalUrl ?? req.url}\n${body}\n${orgId}`)
      .digest('hex');
  }

  private async begin(req: any): Promise<Begin> {
    const raw = req.headers?.['idempotency-key'];
    const key = Array.isArray(raw) ? raw[0] : raw;
    if (typeof key !== 'string' || !key.trim()) throw Errors.idempotencyRequired();
    if (key.length > MAX_KEY_LEN) throw Errors.validation({ reason: 'idempotency_key_too_long', max: MAX_KEY_LEN });
    const userId: string | undefined = req.user?.id;
    if (!userId) throw new AppError('unauthorized', 401, 'Avtorizatsiya talab qilinadi');
    const hash = IdempotencyInterceptor.requestHash(req);

    // Autocommit statement = its own short transaction, visible to concurrent requests immediately.
    const ins = await this.dbService.db.execute<{ key: string }>(sql`
      INSERT INTO idempotency_keys (user_id, key, request_hash, status)
      VALUES (${userId}, ${key}, ${hash}, 'in_progress')
      ON CONFLICT (user_id, key) DO NOTHING RETURNING key`);
    if (ins.rows.length) return { kind: 'fresh', userId, key };

    const ex = await this.dbService.db.execute<{ request_hash: string; status: string; response_code: number | null; response_body: unknown }>(sql`
      SELECT request_hash, status, response_code, response_body FROM idempotency_keys WHERE user_id = ${userId} AND key = ${key}`);
    const row = ex.rows[0];
    if (!row) {
      // Row deleted between our insert attempt and read (previous attempt failed) — let the client retry.
      throw new AppError('request_in_progress', 409, 'So‘rov hali bajarilmoqda, birozdan so‘ng qayta urinib ko‘ring');
    }
    if (row.request_hash !== hash) throw Errors.idempotencyConflict();
    if (row.status !== 'done') {
      throw new AppError('request_in_progress', 409, 'So‘rov hali bajarilmoqda, birozdan so‘ng qayta urinib ko‘ring');
    }
    return { kind: 'replay', code: row.response_code ?? 200, body: row.response_body };
  }
}
