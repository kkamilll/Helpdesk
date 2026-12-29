import path from 'node:path';

/**
 * Whitelist of allowed extensions, MIME types, and magic-byte signatures.
 * Prevents uploading disguised executables, scripts, HTML, or SVG (XSS vector).
 */
const IMAGE_TYPES = new Map([
  ['.png', { mimes: ['image/png'], check: (buf) => buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 }],
  ['.jpg', { mimes: ['image/jpeg'], check: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff }],
  ['.jpeg', { mimes: ['image/jpeg'], check: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff }],
  ['.webp', { mimes: ['image/webp'], check: (buf) => buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP' }],
  ['.gif', { mimes: ['image/gif'], check: (buf) => buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a') }],
]);

const DOCUMENT_TYPES = new Map([
  ['.pdf', { mimes: ['application/pdf'], check: (buf) => buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-' }],
  ['.txt', { mimes: ['text/plain'], check: (buf) => isLikelyPlainText(buf) }],
  ['.log', { mimes: ['text/plain', 'application/octet-stream'], check: (buf) => isLikelyPlainText(buf) }],
  ['.csv', { mimes: ['text/csv', 'text/plain', 'application/vnd.ms-excel'], check: (buf) => isLikelyPlainText(buf) }],
]);

const ALLOWED_TYPES = new Map([...IMAGE_TYPES, ...DOCUMENT_TYPES]);

export const SAFE_INLINE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export function isSafeImageMime(mime) {
  return SAFE_INLINE_IMAGE_MIMES.has(String(mime || '').toLowerCase());
}

function isLikelyPlainText(buf) {
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    const b = buf[i];
    if (b === 0x00) return false;
    if (b < 0x09 || (b > 0x0d && b < 0x20)) return false;
  }
  return true;
}

export function sanitizeFilename(originalName) {
  const base = path.basename(String(originalName || 'plik').normalize('NFC'));
  const cleaned = base
    .replace(/[^\w.\-()ąćęłńóśźżĄĆĘŁŃÓŚŹŻ ]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= 120) return cleaned || 'plik';
  const ext = path.extname(cleaned).slice(0, 10);
  return cleaned.slice(0, 120 - ext.length) + ext;
}

/** Content-Disposition with an ASCII fallback; HTTP headers cannot carry characters such as "ł" directly. */
export function contentDisposition(type, filename) {
  const fallback = filename.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const encoded = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export function validateUploadedFile(file, { imagesOnly = false } = {}) {
  if (!file || !file.buffer) {
    return { valid: false, message: 'Brak pliku.' };
  }
  const ext = path.extname(file.originalname || '').toLowerCase();
  const table = imagesOnly ? IMAGE_TYPES : ALLOWED_TYPES;
  const rule = table.get(ext);
  if (!rule) {
    return {
      valid: false,
      message: imagesOnly
        ? 'Niedozwolony format zdjęcia. Dozwolone: .png, .jpg, .jpeg, .webp, .gif.'
        : 'Niedozwolony typ pliku. Dozwolone rozszerzenia: .png, .jpg, .jpeg, .webp, .gif, .pdf, .txt, .log, .csv.',
    };
  }
  if (!rule.mimes.includes(file.mimetype)) {
    return {
      valid: false,
      message: 'Niezgodny typ MIME pliku.',
    };
  }
  if (!rule.check(file.buffer)) {
    return {
      valid: false,
      message: 'Zawartość pliku nie odpowiada jego rozszerzeniu (błąd weryfikacji sygnatury).',
    };
  }
  return {
    valid: true,
    ext,
    isImage: IMAGE_TYPES.has(ext),
    safeName: sanitizeFilename(file.originalname),
  };
}
