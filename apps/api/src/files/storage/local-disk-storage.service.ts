import { createHmac, timingSafeEqual } from 'crypto';
import { mkdir, readFile, rm, writeFile } from 'fs/promises';
import { dirname, isAbsolute, join, resolve } from 'path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IStorageService, UploadResult } from './storage.interface';

// apps/api root, computed from this compiled/ts-node file's own location
// (dist/files/storage or src/files/storage — either way 3 levels under
// apps/api) rather than process.cwd(), which is not reliably apps/api —
// see the .env resolution comment in app.module.ts for the same issue.
const APPS_API_ROOT = join(__dirname, '..', '..', '..');

// Dev/test-only backend, used when Docker (and therefore a real MinIO
// container) isn't available — see docs decision in the Phase 4 plan.
// Signed URLs are a real HMAC-signed, time-limited token verified by
// FilesController's public raw-download route, not a mock: the same
// authorization guarantee a presigned S3/MinIO URL gives (the URL itself
// is the credential), just backed by disk instead of object storage.
@Injectable()
export class LocalDiskStorageService implements IStorageService {
  private readonly rootDir: string;
  private readonly secret: string;
  private readonly publicUrl: string;

  constructor(private readonly config: ConfigService) {
    const configuredDir = this.config.get<string>('STORAGE_LOCAL_DIR') ?? 'storage';
    this.rootDir = isAbsolute(configuredDir) ? configuredDir : resolve(APPS_API_ROOT, configuredDir);
    this.secret = this.config.get<string>('FILE_SIGNED_URL_SECRET') ?? 'dev-only-insecure-secret';
    const port = this.config.get<string>('PORT') ?? '3001';
    this.publicUrl = this.config.get<string>('API_PUBLIC_URL') ?? `http://localhost:${port}`;
  }

  async uploadFile(file: Express.Multer.File, storageKey: string): Promise<UploadResult> {
    const filePath = this.resolvePath(storageKey);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, file.buffer);
    return { storageKey };
  }

  async downloadFile(storageKey: string): Promise<Buffer> {
    return readFile(this.resolvePath(storageKey));
  }

  async getSignedUrl(storageKey: string, expiresInSeconds = 3600): Promise<string> {
    const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const signature = this.sign(storageKey, expires);
    const key = Buffer.from(storageKey, 'utf8').toString('base64url');
    return `${this.publicUrl}/files/raw?key=${key}&expires=${expires}&sig=${signature}`;
  }

  async deleteFile(storageKey: string): Promise<void> {
    await rm(this.resolvePath(storageKey), { force: true });
  }

  // Used by the public raw-download route to verify a token before
  // streaming bytes off disk.
  verifySignedRequest(encodedKey: string, expires: number, signature: string): string | null {
    if (Date.now() / 1000 > expires) return null;

    const storageKey = Buffer.from(encodedKey, 'base64url').toString('utf8');
    const expected = this.sign(storageKey, expires);
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

    return storageKey;
  }

  private sign(storageKey: string, expires: number): string {
    return createHmac('sha256', this.secret).update(`${storageKey}:${expires}`).digest('hex');
  }

  // Rejects any storageKey that would resolve outside rootDir (e.g. via
  // "..") — storageKey is always server-generated (buildStorageKey), but
  // this keeps the guarantee explicit rather than implicit.
  private resolvePath(storageKey: string): string {
    const filePath = resolve(join(this.rootDir, storageKey));
    if (!filePath.startsWith(this.rootDir)) {
      throw new Error('Invalid storage key');
    }
    return filePath;
  }
}
