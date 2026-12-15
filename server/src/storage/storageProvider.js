import fs from 'node:fs';
import path from 'node:path';

/**
 * Storage provider abstraction:
 * - Works locally out-of-the-box using LocalStorageProvider (local disk / Docker volume).
 * - Ready for cloud hosting (S3 / Cloudflare R2 / MinIO) via STORAGE_DRIVER=s3 in the future.
 */
export class LocalStorageProvider {
  constructor(baseDir) {
    this.baseDir = path.resolve(baseDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  _resolveSafePath(storedName) {
    const safeName = path.basename(String(storedName || ''));
    const fullPath = path.resolve(this.baseDir, safeName);
    if (!fullPath.startsWith(this.baseDir + path.sep) && fullPath !== this.baseDir) {
      throw new Error('Nieprawidłowa ścieżka pliku.');
    }
    return fullPath;
  }

  async save(storedName, buffer) {
    const fullPath = this._resolveSafePath(storedName);
    fs.writeFileSync(fullPath, buffer, { mode: 0o600 });
    return storedName;
  }

  async exists(storedName) {
    const fullPath = this._resolveSafePath(storedName);
    return fs.existsSync(fullPath);
  }

  async readBuffer(storedName) {
    const fullPath = this._resolveSafePath(storedName);
    return fs.readFileSync(fullPath);
  }

  async remove(storedName) {
    if (!storedName) return;
    const fullPath = this._resolveSafePath(storedName);
    if (fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
  }
}

export function createStorageProvider(config) {
  if (config.storageDriver === 'local') {
    return new LocalStorageProvider(config.uploadDir);
  }
  throw new Error(
    `Nieobsługiwany STORAGE_DRIVER="${config.storageDriver}". Użyj "local" (lub skonfiguruj adapter S3/R2 dla hostingu).`
  );
}
