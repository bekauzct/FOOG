-- O'qituvchining o'z AI kaliti ("o'z kalitingiz"): AI savollar uning hisobidan tuziladi.
-- Kalit shifrlangan holda saqlanadi (AES-256-GCM, services/aiKeys.js); hint – oxirgi 4 belgi, ko'rsatish uchun.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS ai_provider TEXT CHECK (ai_provider IN ('openai', 'anthropic')),
  ADD COLUMN IF NOT EXISTS ai_key_enc  TEXT,
  ADD COLUMN IF NOT EXISTS ai_key_hint TEXT,
  ADD COLUMN IF NOT EXISTS ai_model    TEXT;
