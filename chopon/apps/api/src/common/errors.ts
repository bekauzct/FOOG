import { HttpException } from '@nestjs/common';

/** Standard error. Serialized as { error: { code, message, details, traceId } } by AllExceptionsFilter. */
export class AppError extends HttpException {
  constructor(
    public readonly code: string,
    status: number,
    message?: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super({ code, message: message ?? code, details }, status);
  }
}

export const Errors = {
  insufficientFunds: (details?: Record<string, unknown>) => new AppError('insufficient_funds', 409, 'Mablag‘ yetarli emas', details),
  insufficientInventory: (details?: Record<string, unknown>) =>
    new AppError('insufficient_inventory', 409, 'Omborda yetarli mahsulot yo‘q', details),
  invalidState: (details?: Record<string, unknown>) => new AppError('invalid_state_transition', 409, 'Bu holatda amalni bajarib bo‘lmaydi', details),
  notFound: (what = 'resource') => new AppError('not_found', 404, `${what} topilmadi`),
  forbidden: () => new AppError('forbidden', 403, 'Ruxsat yo‘q'),
  orgAccessDenied: () => new AppError('org_access_denied', 403, 'Bu tashkilotga kirish huquqi yo‘q'),
  validation: (details?: Record<string, unknown>) => new AppError('validation_failed', 400, 'Ma’lumot noto‘g‘ri', details),
  forbiddenField: (field: string) => new AppError('forbidden_field', 400, `“${field}” maydonini yuborish mumkin emas`, { field }),
  idempotencyRequired: () => new AppError('idempotency_key_required', 428, 'Idempotency-Key header majburiy'),
  idempotencyConflict: () => new AppError('idempotency_conflict', 409, 'Bu kalit boshqa so‘rov uchun ishlatilgan'),
  selfTrade: () => new AppError('self_trade_forbidden', 409, 'O‘zingiz bilan savdo qilib bo‘lmaydi'),
};
