import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4100),
  WEB_ORIGIN: z.string().default('http://localhost:3100'),
  DATABASE_URL: z.string(),
  REDIS_URL: z.string().default('redis://127.0.0.1:6380'),
  JWT_SECRET: z.string().min(32),
  ACCESS_TTL_SECONDS: z.coerce.number().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().default(30),
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_BOT_USERNAME: z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET: z.string().optional(),
  AUTH_DEV_LOGIN: z.enum(['true', 'false']).default('false'),
  WORLD_CODE: z.string().default('main'),
  SIM_ENABLED: z.enum(['true', 'false']).default('true'),
});

export type Env = z.infer<typeof schema>;
let cached: Env | null = null;

export function env(): Env {
  if (!cached) {
    const parsed = schema.parse(process.env);
    if (parsed.NODE_ENV === 'production' && parsed.AUTH_DEV_LOGIN === 'true') {
      throw new Error('AUTH_DEV_LOGIN must be false in production');
    }
    cached = parsed;
  }
  return cached;
}
