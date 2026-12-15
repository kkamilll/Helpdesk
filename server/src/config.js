import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');
const PROJECT_ROOT = path.resolve(SERVER_ROOT, '..');

// Load .env from project root or server root if present (Node 24 built-in)
for (const envCandidate of [path.join(PROJECT_ROOT, '.env'), path.join(SERVER_ROOT, '.env')]) {
  if (fs.existsSync(envCandidate) && typeof process.loadEnvFile === 'function') {
    try {
      process.loadEnvFile(envCandidate);
    } catch {
      // Ignore malformed optional .env
    }
    break;
  }
}

export function loadConfig(overrides = {}) {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const isProd = nodeEnv === 'production';
  const dbPath = overrides.dbPath ?? process.env.DB_PATH ?? path.join(SERVER_ROOT, 'data', 'helpdesk.db');
  const uploadDir = overrides.uploadDir ?? process.env.UPLOAD_DIR ?? path.join(SERVER_ROOT, 'uploads');

  return {
    host: overrides.host ?? process.env.HOST ?? (isProd ? '0.0.0.0' : '127.0.0.1'),
    port: Number(overrides.port ?? process.env.PORT ?? 3001),
    nodeEnv,
    isProd,
    clientOrigin: overrides.clientOrigin ?? process.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
    dbPath,
    uploadDir,
    storageDriver: overrides.storageDriver ?? process.env.STORAGE_DRIVER ?? 'local',
    sessionTtlHours: Number(overrides.sessionTtlHours ?? process.env.SESSION_TTL_HOURS ?? 12),
    trustProxy: (overrides.trustProxy ?? process.env.TRUST_PROXY) === 'true' || isProd,
    cookieSecure: (overrides.cookieSecure ?? process.env.COOKIE_SECURE) === 'true' || isProd,
    cookieName: 'hd_session',
    maxUploadBytes: 5 * 1024 * 1024, // 5 MB per attachment
    maxAvatarBytes: 2 * 1024 * 1024, // 2 MB per avatar
    maxLoginAttempts: 5,
    lockoutMinutes: 15,
    disableRateLimit: Boolean(overrides.disableRateLimit ?? false),
    slaHours: {
      critical: 4,
      high: 8,
      medium: 24,
      low: 72,
    },
  };
}
