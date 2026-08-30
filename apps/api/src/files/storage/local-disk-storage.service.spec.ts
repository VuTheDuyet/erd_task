import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ConfigService } from '@nestjs/config';
import { LocalDiskStorageService } from './local-disk-storage.service';

function makeConfig(overrides: Record<string, string>): ConfigService {
  return { get: (key: string) => overrides[key] } as unknown as ConfigService;
}

function makeFile(content: string): Express.Multer.File {
  return {
    buffer: Buffer.from(content, 'utf8'),
    originalname: 'test.txt',
    mimetype: 'text/plain',
    size: Buffer.byteLength(content),
  } as Express.Multer.File;
}

describe('LocalDiskStorageService (real filesystem)', () => {
  let tempDir: string;
  let service: LocalDiskStorageService;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'erd-task-storage-'));
    service = new LocalDiskStorageService(
      makeConfig({
        STORAGE_LOCAL_DIR: tempDir,
        FILE_SIGNED_URL_SECRET: 'test-secret',
        API_PUBLIC_URL: 'http://localhost:3001',
        PORT: '3001',
      }),
    );
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('round-trips file bytes through upload -> download', async () => {
    const file = makeFile('hello world');
    await service.uploadFile(file, 'company-1/request-1/hello.txt');

    const downloaded = await service.downloadFile('company-1/request-1/hello.txt');
    expect(downloaded.toString('utf8')).toBe('hello world');
  });

  it('deleteFile removes the file so a later download fails', async () => {
    const file = makeFile('bye');
    await service.uploadFile(file, 'c/r/bye.txt');
    await service.deleteFile('c/r/bye.txt');

    await expect(service.downloadFile('c/r/bye.txt')).rejects.toThrow();
  });

  it('getSignedUrl produces a URL whose token verifySignedRequest accepts', async () => {
    const file = makeFile('signed');
    await service.uploadFile(file, 'c/r/signed.txt');

    const url = await service.getSignedUrl('c/r/signed.txt', 3600);
    const parsed = new URL(url);
    const key = parsed.searchParams.get('key')!;
    const expires = Number(parsed.searchParams.get('expires'));
    const sig = parsed.searchParams.get('sig')!;

    expect(service.verifySignedRequest(key, expires, sig)).toBe('c/r/signed.txt');
  });

  it('rejects a tampered signature', async () => {
    const url = await service.getSignedUrl('c/r/whatever.txt', 3600);
    const parsed = new URL(url);
    const key = parsed.searchParams.get('key')!;
    const expires = Number(parsed.searchParams.get('expires'));

    expect(service.verifySignedRequest(key, expires, 'not-the-real-signature')).toBeNull();
  });

  it('rejects an expired link', async () => {
    const url = await service.getSignedUrl('c/r/whatever.txt', 3600);
    const parsed = new URL(url);
    const key = parsed.searchParams.get('key')!;
    const sig = parsed.searchParams.get('sig')!;
    const alreadyExpired = Math.floor(Date.now() / 1000) - 10;

    // Re-sign isn't possible without the secret, so this exercises the
    // expiry check specifically: same key, a genuinely past expires value.
    expect(service.verifySignedRequest(key, alreadyExpired, sig)).toBeNull();
  });
});
