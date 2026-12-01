import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { config } from '../config.js';
import { HttpError } from '../middleware/errors.js';

const LANGUAGE_NAMES = {
  uz: 'Uzbek (Latin script, use the ʻ and ʼ characters correctly, e.g. "Oʻzbekiston", "maʼlumot")',
  ru: 'Russian',
  en: 'English',
};

const DIFFICULTY_GUIDE = {
  easy: 'Easy: basic recall of key facts and definitions, suitable for beginners.',
  medium: 'Medium: understanding and application; requires more than memorisation.',
  hard: 'Hard: analysis, multi-step reasoning, tricky but fair distractors.',
};

const aiQuestionSchema = z.object({
  text: z.string().trim().min(1).max(500),
  options: z.array(z.string().trim().min(1).max(200)).length(4),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().trim().max(1000).default(''),
});

const aiResponseSchema = z.object({
  title: z.string().trim().min(1).max(150),
  questions: z.array(z.unknown()).min(1),
});

let client = null;
function getClient() {
  if (!config.openaiApiKey) return null;
  if (!client) client = new OpenAI({ apiKey: config.openaiApiKey, timeout: 90_000, maxRetries: 1 });
  return client;
}

export const aiAvailable = (own) => Boolean(own) || Boolean(config.openaiApiKey) || config.aiMock;

function shuffleOptions(q) {
  const order = [0, 1, 2, 3];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return {
    ...q,
    options: order.map((i) => q.options[i]),
    correctIndex: order.indexOf(q.correctIndex),
  };
}

function buildPrompt({ topic, sourceText, language, count, difficulty }) {
  const system = [
    'You are an expert teacher who writes high-quality multiple-choice quiz questions.',
    'Return ONLY valid JSON matching this shape:',
    '{"title": string, "questions": [{"text": string, "options": [string, string, string, string], "correctIndex": 0|1|2|3, "explanation": string}]}',
    'Rules:',
    '- Exactly 4 options per question, exactly one correct, all options distinct and plausible.',
    '- Question text ≤ 200 characters, each option ≤ 80 characters.',
    '- The explanation (1–2 sentences) says why the correct answer is right.',
    '- Be factually accurate. Do not invent facts. No "all of the above" / "none of the above".',
    '- Do not number the questions or prefix options with letters.',
  ].join('\n');

  const parts = [
    `Language for ALL text (title, questions, options, explanations): ${LANGUAGE_NAMES[language]}.`,
    `Number of questions: ${count}.`,
    `Difficulty: ${DIFFICULTY_GUIDE[difficulty]}`,
  ];
  if (topic) parts.push(`Topic: ${topic}`);
  if (sourceText) {
    parts.push(
      'Base every question strictly on the source material below. Do not ask about facts not contained in it.',
      '--- SOURCE MATERIAL START ---',
      sourceText,
      '--- SOURCE MATERIAL END ---',
    );
  }
  return { system, user: parts.join('\n') };
}

function mockQuestions({ topic, count, language }) {
  const label = { uz: 'Savol', ru: 'Вопрос', en: 'Question' }[language];
  return {
    title: topic || 'Demo quiz',
    questions: Array.from({ length: count }, (_, i) => ({
      text: `${label} ${i + 1}: ${topic || 'demo'} — 2 + ${i} = ?`,
      options: [String(2 + i), String(3 + i), String(4 + i), String(5 + i)],
      correctIndex: 0,
      explanation: `2 + ${i} = ${2 + i}`,
    })),
  };
}

// Claude JSON chiqishi uchun sxema (structured outputs). Raqam/uzunlik cheklovlari bu yerda yo'q – ular kodda (zod) tekshiriladi.
const QUIZ_JSON_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctIndex: { type: 'integer', enum: [0, 1, 2, 3] },
          explanation: { type: 'string' },
        },
        required: ['text', 'options', 'correctIndex', 'explanation'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'questions'],
  additionalProperties: false,
};

function providerError(name, err) {
  console.error(`[ai] ${name} request failed:`, err?.status, err?.message);
  if (err instanceof HttpError) return err;
  if (err?.status === 401 || err?.status === 403) return new HttpError(502, `${name} API kalitni rad etdi. Sozlamalarda kalitni tekshiring.`);
  if (err?.status === 429) return new HttpError(429, `${name}: limit yoki hisobda mablag‘ tugagan. Birozdan keyin urinib ko‘ring.`);
  if (err?.status === 400 && /credit|balance|billing/i.test(err?.message || '')) return new HttpError(402, `${name} hisobida mablag‘ yetarli emas`);
  return new HttpError(502, 'AI generation failed, please try again');
}

async function viaOpenAI(client, model, system, user) {
  let completion;
  try {
    completion = await client.chat.completions.create({
      model,
      response_format: { type: 'json_object' },
      temperature: 0.7,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    });
  } catch (err) {
    throw providerError('OpenAI', err);
  }
  try {
    return JSON.parse(completion.choices[0]?.message?.content || '');
  } catch {
    throw new HttpError(502, 'AI returned an invalid response, please try again');
  }
}

/** O'qituvchining Anthropic kaliti bilan (Claude). Opus/Sonnet 5.5 da xavfsizlik rad etsa – server tomonda zaxira model. */
async function viaClaude(apiKey, model, system, user) {
  const client = new Anthropic({ apiKey, timeout: 120_000, maxRetries: 1 });
  const fallback = model !== 'claude-haiku-5-5';
  let response;
  try {
    const params = {
      model,
      max_tokens: 16000,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: QUIZ_JSON_SCHEMA } },
    };
    response = fallback
      ? await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
      : await client.messages.create(params);
  } catch (err) {
    throw providerError('Claude', err);
  }
  if (response.stop_reason === 'refusal') throw new HttpError(422, 'AI bu mavzu bo‘yicha savol tuzishdan bosh tortdi. Mavzuni o‘zgartirib ko‘ring.');
  if (response.stop_reason === 'max_tokens') throw new HttpError(502, 'AI javobi juda uzun bo‘lib ketdi – savollar sonini kamaytiring');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(502, 'AI returned an invalid response, please try again');
  }
}

/**
 * Generates quiz questions: the teacher's own key (OpenAI or Claude) if saved, otherwise the platform OpenAI key.
 * Invalid individual questions are dropped; the call fails if too few remain.
 */
export async function generateQuiz({ topic, sourceText, language, count, difficulty, ownKey }) {
  if (!topic && !sourceText) throw new HttpError(400, 'Provide a topic or upload a document');

  let raw;
  const { system, user } = buildPrompt({ topic, sourceText, language, count, difficulty });
  if (ownKey?.provider === 'anthropic') {
    raw = await viaClaude(ownKey.apiKey, ownKey.model, system, user);
  } else if (ownKey?.provider === 'openai') {
    raw = await viaOpenAI(new OpenAI({ apiKey: ownKey.apiKey, timeout: 90_000, maxRetries: 1 }), ownKey.model, system, user);
  } else {
    const openai = getClient();
    if (openai) raw = await viaOpenAI(openai, config.openaiModel, system, user);
    else if (config.aiMock) raw = mockQuestions({ topic, count, language });
    else throw new HttpError(503, 'AI uchun kalit yo‘q: Sozlamalar → «AI kaliti» bo‘limida o‘z OpenAI yoki Claude kalitingizni kiriting.');
  }

  const parsed = aiResponseSchema.safeParse(raw);
  if (!parsed.success) throw new HttpError(502, 'AI returned an unexpected format, please try again');

  const questions = [];
  for (const q of parsed.data.questions) {
    const r = aiQuestionSchema.safeParse(q);
    if (!r.success) continue;
    const distinct = new Set(r.data.options.map((o) => o.toLowerCase()));
    if (distinct.size !== 4) continue;
    questions.push(shuffleOptions(r.data));
  }
  if (questions.length === 0) throw new HttpError(502, 'AI did not return any usable questions');

  return { title: parsed.data.title, questions: questions.slice(0, count) };
}
