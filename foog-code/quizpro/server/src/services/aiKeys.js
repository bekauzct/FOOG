// O'qituvchilarning shaxsiy AI kalitlari: bazada shifrlangan saqlanadi, brauzerga hech qachon qaytarilmaydi.
import crypto from 'node:crypto';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';
import { query } from '../db.js';
import { HttpError } from '../middleware/errors.js';

// Har provayder uchun tanlanadigan modellar (birinchisi – standart). Narxni o'qituvchi o'zi tanlaydi.
export const AI_MODELS = {
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
};

// AI_KEYS_SECRET bo'lmasa JWT_SECRET'dan olinadi (JWT_SECRET o'zgarsa, saqlangan kalitlarni qayta kiritish kerak bo'ladi)
const key = () => crypto.createHash('sha256').update(`${process.env.AI_KEYS_SECRET || config.jwtSecret}:quizpro-ai-keys`).digest();

export function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
export function decrypt(blob) {
  try {
    const [iv, tag, enc] = blob.split('.').map((s) => Buffer.from(s, 'base64'));
    const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

/** Foydalanuvchining kaliti: { provider, apiKey, model } yoki null */
export async function userAiKey(userId) {
  const { rows } = await query('SELECT ai_provider, ai_key_enc, ai_model FROM users WHERE id = $1', [userId]);
  const r = rows[0];
  if (!r?.ai_provider || !r.ai_key_enc) return null;
  const apiKey = decrypt(r.ai_key_enc);
  if (!apiKey) return null;
  return { provider: r.ai_provider, apiKey, model: r.ai_model || AI_MODELS[r.ai_provider][0] };
}

export async function aiKeyInfo(userId) {
  const { rows } = await query('SELECT ai_provider, ai_key_hint, ai_model, ai_key_enc FROM users WHERE id = $1', [userId]);
  const r = rows[0] || {};
  return {
    provider: r.ai_key_enc ? r.ai_provider : null,
    hint: r.ai_key_enc ? r.ai_key_hint : null,
    model: r.ai_key_enc ? (r.ai_model || AI_MODELS[r.ai_provider]?.[0]) : null,
    models: AI_MODELS,
    platformAvailable: Boolean(config.openaiApiKey) || config.aiMock,
  };
}

/** Kalitni tekshirish: modellar ro'yxatini so'raydi (pullik generatsiya qilmaydi) */
async function verify(provider, apiKey) {
  try {
    if (provider === 'openai') await new OpenAI({ apiKey, timeout: 15_000, maxRetries: 0 }).models.list();
    else await new Anthropic({ apiKey, timeout: 15_000, maxRetries: 0 }).models.list({ limit: 1 });
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) throw new HttpError(400, 'API kalit noto‘g‘ri yoki faol emas');
    if (err?.status === 429) return; // limit – kalit baribir haqiqiy
    throw new HttpError(502, 'Provayderga ulanib bo‘lmadi, keyinroq urinib ko‘ring');
  }
}

export async function saveAiKey(userId, { provider, apiKey, model }) {
  const m = model && AI_MODELS[provider].includes(model) ? model : AI_MODELS[provider][0];
  if (apiKey) {
    await verify(provider, apiKey);
    await query('UPDATE users SET ai_provider = $2, ai_key_enc = $3, ai_key_hint = $4, ai_model = $5 WHERE id = $1', [userId, provider, encrypt(apiKey), apiKey.slice(-4), m]);
  } else {
    // Faqat modelni almashtirish (kalit o'zgarmaydi)
    const r = await query('UPDATE users SET ai_model = $3 WHERE id = $1 AND ai_provider = $2 AND ai_key_enc IS NOT NULL', [userId, provider, m]);
    if (!r.rowCount) throw new HttpError(400, 'Avval API kalitni kiriting');
  }
}

export const removeAiKey = (userId) => query('UPDATE users SET ai_provider = NULL, ai_key_enc = NULL, ai_key_hint = NULL, ai_model = NULL WHERE id = $1', [userId]);
