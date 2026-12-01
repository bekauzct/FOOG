import mammoth from 'mammoth';
// Import the library file directly: the package index runs a debug self-test on load.
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { HttpError } from '../middleware/errors.js';

const MAX_CHARS = 15_000;

export const ALLOWED_TYPES = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'text/plain': 'txt',
};

export function detectKind(file) {
  const ext = file.originalname.toLowerCase().split('.').pop();
  if (['pdf', 'docx', 'txt'].includes(ext)) return ext;
  return ALLOWED_TYPES[file.mimetype] || null;
}

/** Extracts plain text from an uploaded PDF, DOCX or TXT buffer. */
export async function extractText(file) {
  const kind = detectKind(file);
  if (!kind) throw new HttpError(400, 'Unsupported file type. Use PDF, DOCX or TXT.');

  let text = '';
  try {
    if (kind === 'pdf') {
      if (file.buffer.subarray(0, 5).toString() !== '%PDF-') throw new Error('not a pdf');
      text = (await pdfParse(file.buffer)).text;
    } else if (kind === 'docx') {
      text = (await mammoth.extractRawText({ buffer: file.buffer })).value;
    } else {
      text = file.buffer.toString('utf8');
    }
  } catch {
    throw new HttpError(400, `Could not read the ${kind.toUpperCase()} file. Is it valid and not password-protected?`);
  }

  text = text.replace(/\u0000/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length < 50) {
    throw new HttpError(400, 'The document contains too little readable text (scanned PDFs are not supported).');
  }
  return { text: text.slice(0, MAX_CHARS), truncated: text.length > MAX_CHARS, kind };
}
