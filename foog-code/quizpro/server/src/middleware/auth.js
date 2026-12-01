import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from './errors.js';

export function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

/** Verifies a JWT and loads the (still active) user. Returns null when invalid. */
export async function userFromToken(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const { rows } = await query(
      'SELECT id, name, email, role, is_active FROM users WHERE id = $1',
      [payload.sub],
    );
    const user = rows[0];
    if (!user || !user.is_active) return null;
    return user;
  } catch {
    return null;
  }
}

function bearer(req) {
  const h = req.headers.authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

export async function optionalAuth(req, _res, next) {
  req.user = await userFromToken(bearer(req));
  next();
}

export async function requireAuth(req, _res, next) {
  const user = await userFromToken(bearer(req));
  if (!user) return next(new HttpError(401, 'Authentication required'));
  req.user = user;
  next();
}

export const requireRole = (...roles) => (req, _res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return next(new HttpError(403, 'You do not have permission for this action'));
  }
  next();
};

export const isTeacher = requireRole('teacher', 'admin');
export const isAdmin = requireRole('admin');
