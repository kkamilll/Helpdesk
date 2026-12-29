import multer from 'multer';

export function errorHandler(err, _req, res, _next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: err.field === 'avatar'
          ? 'Zdjęcie jest zbyt duże. Maksymalny rozmiar to 2 MB.'
          : 'Plik jest zbyt duży. Maksymalny rozmiar załącznika to 5 MB.',
        code: 'FILE_TOO_LARGE',
      });
    }
    return res.status(400).json({ error: 'Błąd przesyłania pliku.', code: 'UPLOAD_ERROR' });
  }

  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Nieprawidłowy format JSON.', code: 'INVALID_JSON' });
  }

  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Żądanie jest zbyt duże.', code: 'PAYLOAD_TOO_LARGE' });
  }

  // Other client errors reported by Express (e.g. malformed URL encoding)
  if (err?.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: 'Nieprawidłowe żądanie.', code: 'BAD_REQUEST' });
  }

  console.error('[SERVER_ERROR]', err);
  return res.status(500).json({
    error: 'Wystąpił wewnętrzny błąd serwera.',
    code: 'INTERNAL_ERROR',
  });
}
