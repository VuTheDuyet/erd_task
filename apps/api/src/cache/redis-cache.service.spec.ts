import { ConfigService } from '@nestjs/config';

const mockGet = jest.fn();
const mockSet = jest.fn();
const mockDel = jest.fn();

jest.mock('ioredis', () =>
  jest.fn().mockImplementation(() => ({ get: mockGet, set: mockSet, del: mockDel })),
);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { RedisCacheService } = require('./redis-cache.service');

function makeConfig(): ConfigService {
  return { get: () => 'redis://localhost:6379' } as unknown as ConfigService;
}

describe('RedisCacheService (mocked ioredis)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('get() parses the stored JSON value', async () => {
    mockGet.mockResolvedValue('{"a":1}');
    const cache = new RedisCacheService(makeConfig());
    await expect(cache.get('key')).resolves.toEqual({ a: 1 });
    expect(mockGet).toHaveBeenCalledWith('key');
  });

  it('get() returns undefined when the key is missing', async () => {
    mockGet.mockResolvedValue(null);
    const cache = new RedisCacheService(makeConfig());
    await expect(cache.get('missing')).resolves.toBeUndefined();
  });

  it('set() stores the JSON-serialized value with an EX ttl', async () => {
    const cache = new RedisCacheService(makeConfig());
    await cache.set('key', { a: 1 }, 60);
    expect(mockSet).toHaveBeenCalledWith('key', '{"a":1}', 'EX', 60);
  });

  it('del() removes the key', async () => {
    const cache = new RedisCacheService(makeConfig());
    await cache.del('key');
    expect(mockDel).toHaveBeenCalledWith('key');
  });
});
