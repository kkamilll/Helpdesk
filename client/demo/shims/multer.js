// Przesyłanie plików: backend.js zamienia FormData na listę plików, tu zostaje tylko limit rozmiaru.
class MulterError extends Error {
  constructor(code) { super(code); this.code = code; }
}

export default function multer({ limits }) {
  const check = (assign) => (req, _res, next) => {
    const files = req.uploads || [];
    if (files.some((f) => f.size > limits.fileSize)) return next(new MulterError('LIMIT_FILE_SIZE'));
    if (files.length > limits.files) return next(new MulterError('LIMIT_FILE_COUNT'));
    assign(req, files);
    return next();
  };
  return {
    single: (name) => check((req, files) => { req.file = files.find((f) => f.fieldname === name); }),
    fields: () => check((req, files) => { req.files = Object.groupBy(files, (f) => f.fieldname); }),
  };
}
Object.assign(multer, { MulterError, memoryStorage: () => null });
