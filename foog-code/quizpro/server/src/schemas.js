import { z } from 'zod';

export const LANGUAGES = ['uz', 'ru', 'en'];
export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const GAME_MODES = ['classic', 'accuracy', 'blitz'];
export const TIME_LIMITS = [5, 10, 20, 30, 60, 90, 120];
export const POINT_VALUES = [0, 500, 1000, 2000];

const trimmed = (min, max) => z.string().trim().min(min).max(max);

export const registerSchema = z.object({
  name: trimmed(2, 80),
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  role: z.enum(['teacher', 'player']).default('teacher'),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(128),
});

export const questionSchema = z.object({
  text: trimmed(1, 500),
  options: z.array(trimmed(1, 200)).length(4, 'Each question needs exactly 4 options'),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().trim().max(1000).default(''),
  timeLimit: z.number().int().min(5).max(240).default(20),
  points: z.number().int().refine((v) => POINT_VALUES.includes(v), 'Invalid points value').default(1000),
});

export const quizSchema = z.object({
  title: trimmed(1, 150),
  description: z.string().trim().max(1000).default(''),
  language: z.enum(LANGUAGES).default('uz'),
  difficulty: z.enum(DIFFICULTIES).default('medium'),
  source: z.enum(['manual', 'ai_topic', 'ai_document']).default('manual'),
  questions: z.array(questionSchema).max(100).default([]),
});

export const generateSchema = z.object({
  topic: z.string().trim().max(300).default(''),
  language: z.enum(LANGUAGES).default('uz'),
  count: z.coerce.number().int().min(1).max(30).default(10),
  difficulty: z.enum(DIFFICULTIES).default('medium'),
  timeLimit: z.coerce.number().int().min(5).max(240).default(20),
});

export const createSessionSchema = z.object({
  quizId: z.string().uuid(),
  mode: z.enum(GAME_MODES).default('classic'),
  auto: z.boolean().default(true),
  // self – har kim o'z tezligida (javob berishi bilan keyingi savol); live – hamma birga, boshlovchi ekrani bo'yicha
  pace: z.enum(['self', 'live']).default('self'),
});

export const nicknameSchema = z
  .string()
  .trim()
  .min(2, 'Nickname must be 2–20 characters')
  .max(20, 'Nickname must be 2–20 characters')
  .regex(/^[\p{L}\p{N} _.\-ʻʼ']+$/u, 'Nickname contains invalid characters');

export const pinSchema = z.string().regex(/^\d{6}$/, 'PIN must be 6 digits');
