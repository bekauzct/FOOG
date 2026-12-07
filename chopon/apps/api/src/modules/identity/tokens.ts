import { createHash, randomBytes } from 'crypto';
import * as jwt from 'jsonwebtoken';
import { AppError } from '../../common/errors';
import { identityConfig } from './identity.config';

export interface AccessClaims {
  sub: string;
  roles: string[];
  /** session family id — lets logout / sessions list know the current session */
  fid?: string;
}

export function signAccessToken(claims: AccessClaims, ttlSeconds?: number): string {
  const cfg = identityConfig();
  return jwt.sign({ roles: claims.roles, fid: claims.fid }, cfg.jwtSecret, {
    algorithm: 'HS256',
    subject: claims.sub,
    expiresIn: ttlSeconds ?? cfg.accessTtlSeconds,
  });
}

export function verifyAccessToken(token: string): AccessClaims {
  try {
    const p = jwt.verify(token, identityConfig().jwtSecret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (!p.sub || typeof p.sub !== 'string') throw new Error('no sub');
    return { sub: p.sub, roles: Array.isArray(p.roles) ? p.roles : [], fid: typeof p.fid === 'string' ? p.fid : undefined };
  } catch (e) {
    if (e instanceof jwt.TokenExpiredError) throw new AppError('token_expired', 401, 'Sessiya muddati tugagan');
    throw new AppError('unauthorized', 401, 'Avtorizatsiya talab qilinadi');
  }
}

export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
