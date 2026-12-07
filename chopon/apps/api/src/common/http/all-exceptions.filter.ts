import { ArgumentsHost, Catch, ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { AppError } from '../errors';

/** Serializes every error as { error: { code, message, details, traceId } } (API.md §1.4). */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const traceId = randomUUID().replace(/-/g, '').slice(0, 16);
    let status = 500;
    let code = 'internal_error';
    let message = 'Ichki xatolik';
    let details: unknown;

    if (exception instanceof AppError) {
      status = exception.getStatus();
      code = exception.code;
      const body = exception.getResponse() as any;
      message = body.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse() as any;
      code = status === 404 ? 'not_found' : status === 429 ? 'rate_limited' : status === 401 ? 'unauthorized' : 'http_error';
      message = typeof body === 'string' ? body : body.message ?? message;
    } else if ((exception as any)?.code === '23505' || (exception as any)?.cause?.code === '23505') {
      status = 409;
      code = 'conflict';
      message = 'Takroriy yozuv';
    } else if (/ledger_balance_non_negative|batch_qty_non_negative|batch_reserved_valid/.test(String((exception as any)?.message))) {
      // DB constraint as last line of defence
      status = 409;
      code = /ledger/.test(String((exception as any)?.message)) ? 'insufficient_funds' : 'insufficient_inventory';
      message = code === 'insufficient_funds' ? 'Mablag‘ yetarli emas' : 'Omborda yetarli mahsulot yo‘q';
    }

    if (status >= 500) this.log.error(`[${traceId}] ${(exception as any)?.stack ?? exception}`);
    res.status(status).json({ error: { code, message, details, traceId } });
  }
}
