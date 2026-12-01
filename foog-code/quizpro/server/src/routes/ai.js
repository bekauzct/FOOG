import { Router } from 'express';
import multer from 'multer';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { config } from '../config.js';
import { withTransaction } from '../db.js';
import { generateSchema } from '../schemas.js';
import { isTeacher, requireAuth } from '../middleware/auth.js';
import { HttpError } from '../middleware/errors.js';
import { aiAvailable, generateQuiz } from '../services/ai.js';
import { detectKind, extractText } from '../services/fileParser.js';
import { insertQuiz, loadQuiz } from './quizzes.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: config.maxUploadMb * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (detectKind(file)) cb(null, true);
    else cb(new HttpError(400, 'Unsupported file type. Use PDF, DOCX or TXT.'));
  },
});

const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: Number(process.env.AI_RATE_LIMIT || 30),
  keyGenerator: (req) => req.user?.id || ipKeyGenerator(req.ip),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'AI generation limit reached for this hour' },
});

router.get('/status', requireAuth, (_req, res) => {
  res.json({ available: aiAvailable(), mock: !config.openaiApiKey && config.aiMock });
});

/**
 * POST /api/ai/generate (multipart/form-data or JSON)
 * fields: topic, language, count, difficulty, timeLimit; optional file (pdf/docx/txt)
 * Generates questions and saves them as a new quiz the teacher can then edit.
 */
router.post('/generate', requireAuth, isTeacher, aiLimiter, upload.single('file'), async (req, res) => {
  const params = generateSchema.parse(req.body);
  let sourceText = '';
  let truncated = false;
  if (req.file) {
    ({ text: sourceText, truncated } = await extractText(req.file));
  }
  if (!params.topic && !sourceText) throw new HttpError(400, 'Provide a topic or upload a document');

  const result = await generateQuiz({ ...params, sourceText });
  const id = await withTransaction((c) =>
    insertQuiz(c, req.user.id, {
      title: (params.topic || result.title).slice(0, 150),
      description: req.file ? `AI: ${req.file.originalname}`.slice(0, 1000) : 'AI yordamida yaratilgan',
      language: params.language,
      difficulty: params.difficulty,
      source: req.file ? 'ai_document' : 'ai_topic',
      questions: result.questions.map((q) => ({ ...q, timeLimit: params.timeLimit, points: 1000 })),
    }),
  );
  res.status(201).json({
    quiz: await loadQuiz(req.user, id),
    requested: params.count,
    generated: result.questions.length,
    truncated,
  });
});

export default router;
