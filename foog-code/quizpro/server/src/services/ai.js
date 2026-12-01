import OpenAI from 'openai';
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

export const aiAvailable = () => Boolean(config.openaiApiKey) || config.aiMock;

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

/**
 * Generates quiz questions with the OpenAI API.
 * Invalid individual questions are dropped; the call fails if too few remain.
 */
export async function generateQuiz({ topic, sourceText, language, count, difficulty }) {
  if (!topic && !sourceText) throw new HttpError(400, 'Provide a topic or upload a document');

  let raw;
  const openai = getClient();
  if (!openai) {
    if (!config.aiMock) {
      throw new HttpError(503, 'AI generation is not configured. Set OPENAI_API_KEY on the server.');
    }
    raw = mockQuestions({ topic, count, language });
  } else {
    const { system, user } = buildPrompt({ topic, sourceText, language, count, difficulty });
    let completion;
    try {
      completion = await openai.chat.completions.create({
        model: config.openaiModel,
        response_format: { type: 'json_object' },
        temperature: 0.7,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      });
    } catch (err) {
      console.error('[ai] OpenAI request failed:', err?.status, err?.message);
      if (err?.status === 401) throw new HttpError(502, 'AI provider rejected the API key');
      if (err?.status === 429) throw new HttpError(429, 'AI provider rate limit reached, try again shortly');
      throw new HttpError(502, 'AI generation failed, please try again');
    }
    try {
      raw = JSON.parse(completion.choices[0]?.message?.content || '');
    } catch {
      throw new HttpError(502, 'AI returned an invalid response, please try again');
    }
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
