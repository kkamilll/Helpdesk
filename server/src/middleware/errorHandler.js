import multer from 'multer';

export function errorHandler(err, _req, res, _next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({
        error: 'Plik jest zbyt duży. Maksymalny rozmiar załącznika to 5 MB.',
        code: 'FILE_TOO_LARGE',
      });
    }
    return res.status(400).json({ error: 'Błąd przesyłania pliku.', code: 'UPLOAD_ERROR' });
  }

  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Nieprawidłowy format JSON.', code: 'INVALID_JSON' });
  }

  console.error('[SERVER_ERROR]', err);
  return res.status(500).json({
    error: 'Wystąpił wewnętrzny błąd serwera.',
    code: 'INTERNAL_ERROR',
  });
}
