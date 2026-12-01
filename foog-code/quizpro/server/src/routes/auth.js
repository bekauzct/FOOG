import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import { query } from '../db.js';
import { loginSchema, registerSchema } from '../schemas.js';
import { z } from 'zod';
import { isTeacher, requireAuth, signToken } from '../middleware/auth.js';
import { aiKeyInfo, removeAiKey, saveAiKey } from '../services/aiKeys.js';
import { HttpError } from '../middleware/errors.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT || 30),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later' },
});
// Kalitni tekshirish provayderga so'rov yuboradi – ko'p urinishni cheklaymiz
const aiKeyLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, keyGenerator: (req) => req.user.id, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many attempts, please try again later' } });

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

router.post('/register', authLimiter, async (req, res) => {
  const data = registerSchema.parse(req.body);
  const hash = await bcrypt.hash(data.password, 10);
  try {
    const { rows } = await query(
      `INSERT INTO users(name, email, password_hash, role) VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, role`,
      [data.name, data.email, hash, data.role],
    );
    res.status(201).json({ token: signToken(rows[0]), user: publicUser(rows[0]) });
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'An account with this email already exists');
    throw err;
  }
});

router.post('/login', authLimiter, async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const { rows } = await query('SELECT * FROM users WHERE email = $1', [email]);
  const user = rows[0];
  // Compare against a dummy hash when the user doesn't exist to keep timing uniform.
  const ok = await bcrypt.compare(password, user?.password_hash || '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv');
  if (!user || !ok) throw new HttpError(401, 'Invalid email or password');
  if (!user.is_active) throw new HttpError(403, 'This account has been disabled');
  res.json({ token: signToken(user), user: publicUser(user) });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

// ---- O'z AI kalitingiz (faqat o'qituvchi va admin) ----
const aiKeySchema = z.object({
  provider: z.enum(['openai', 'anthropic']),
  apiKey: z.string().trim().min(20, 'API kalit juda qisqa').max(300).optional().or(z.literal('').transform(() => undefined)),
  model: z.string().trim().max(60).optional(),
});
router.get('/ai-key', requireAuth, isTeacher, async (req, res) => {
  res.json(await aiKeyInfo(req.user.id));
});
router.put('/ai-key', requireAuth, isTeacher, aiKeyLimiter, async (req, res) => {
  await saveAiKey(req.user.id, aiKeySchema.parse(req.body));
  res.json(await aiKeyInfo(req.user.id));
});
router.delete('/ai-key', requireAuth, isTeacher, async (req, res) => {
  await removeAiKey(req.user.id);
  res.json(await aiKeyInfo(req.user.id));
});

export default router;
