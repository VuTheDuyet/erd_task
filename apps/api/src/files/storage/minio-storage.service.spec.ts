import { ConfigService } from '@nestjs/config';

const mockClient = {
  bucketExists: jest.fn(),
  makeBucket: jest.fn(),
  putObject: jest.fn(),
  getObject: jest.fn(),
  presignedGetObject: jest.fn(),
  removeObject: jest.fn(),
};

// No live MinIO in this environment (see Phase 4 plan) — this verifies
// MinioStorageService talks to the SDK with the right bucket/object
// arguments, without needing a real server.
jest.mock('minio', () => ({
  Client: jest.fn().mockImplementation(() => mockClient),
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { MinioStorageService } = require('./minio-storage.service');

function makeConfig(overrides: Record<string, string>): ConfigService {
  return { get: (key: string) => overrides[key] } as unknown as ConfigService;
}

function makeFile(): Express.Multer.File {
  return {
    buffer: Buffer.from('content'),
    originalname: 'a.txt',
    mimetype: 'text/plain',
    size: 7,
  } as Express.Multer.File;
}

describe('MinioStorageService (mocked SDK)', () => {
  const config = makeConfig({
    STORAGE_BUCKET: 'test-bucket',
    MINIO_ENDPOINT: 'localhost',
    MINIO_PORT: '9000',
    MINIO_USE_SSL: 'false',
    MINIO_ACCESS_KEY: 'k',
    MINIO_SECRET_KEY: 's',
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('onModuleInit creates the bucket when it does not exist', async () => {
    mockClient.bucketExists.mockResolvedValue(false);
    const service = new MinioStorageService(config);
    await service.onModuleInit();
    expect(mockClient.makeBucket).toHaveBeenCalledWith('test-bucket');
  });

  it('onModuleInit does not recreate an existing bucket', async () => {
    mockClient.bucketExists.mockResolvedValue(true);
    const service = new MinioStorageService(config);
    await service.onModuleInit();
    expect(mockClient.makeBucket).not.toHaveBeenCalled();
  });

  it('uploadFile puts the object under the configured bucket with the given key', async () => {
    const service = new MinioStorageService(config);
    await service.uploadFile(makeFile(), 'company-1/request-1/a.txt');
    expect(mockClient.putObject).toHaveBeenCalledWith(
      'test-bucket',
      'company-1/request-1/a.txt',
      expect.any(Buffer),
      7,
      { 'Content-Type': 'text/plain' },
    );
  });

  it('getSignedUrl delegates to presignedGetObject with the expiry', async () => {
    mockClient.presignedGetObject.mockResolvedValue('https://minio.example/signed');
    const service = new MinioStorageService(config);
    const url = await service.getSignedUrl('key', 900);
    expect(mockClient.presignedGetObject).toHaveBeenCalledWith('test-bucket', 'key', 900);
    expect(url).toBe('https://minio.example/signed');
  });

  it('deleteFile removes the object from the configured bucket', async () => {
    const service = new MinioStorageService(config);
    await service.deleteFile('company-1/request-1/a.txt');
    expect(mockClient.removeObject).toHaveBeenCalledWith('test-bucket', 'company-1/request-1/a.txt');
  });
});
