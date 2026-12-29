import rateLimit from 'express-rate-limit';

export function createRateLimiters(config) {
  if (config.disableRateLimit) {
    const passthrough = (_req, _res, next) => next();
    return { authLimiter: passthrough, apiLimiter: passthrough };
  }

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Zbyt wiele prób uwierzytelniania. Spróbuj ponownie za 15 minut.',
      code: 'RATE_LIMITED',
    },
  });

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 3000, // per IP: a whole office may share one address, and each open tab polls notifications
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Przekroczono limit żądań. Odczekaj chwilę i spróbuj ponownie.',
      code: 'RATE_LIMITED',
    },
  });

  return { authLimiter, apiLimiter };
}
