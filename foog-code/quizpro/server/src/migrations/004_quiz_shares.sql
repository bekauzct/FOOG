-- Testni boshqa o'qituvchiga ulashish: havola (token) orqali yoki sayt ichida to'g'ridan-to'g'ri (to_user)
CREATE TABLE IF NOT EXISTS quiz_shares (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id     UUID NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
  from_user   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user     UUID REFERENCES users(id) ON DELETE CASCADE,  -- NULL: ochiq havola
  token       TEXT UNIQUE,                                  -- faqat havola uchun
  note        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at TIMESTAMPTZ,
  declined_at TIMESTAMPTZ,
  copies      INT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS quiz_shares_to_idx ON quiz_shares(to_user) WHERE to_user IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS quiz_shares_link_idx ON quiz_shares(quiz_id) WHERE token IS NOT NULL;
