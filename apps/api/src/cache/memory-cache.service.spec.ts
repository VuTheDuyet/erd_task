import { MemoryCacheService } from './memory-cache.service';

describe('MemoryCacheService', () => {
  it('returns undefined for a key that was never set', async () => {
    const cache = new MemoryCacheService();
    await expect(cache.get('missing')).resolves.toBeUndefined();
  });

  it('returns the stored value before it expires', async () => {
    const cache = new MemoryCacheService();
    await cache.set('key', { hello: 'world' }, 60);
    await expect(cache.get('key')).resolves.toEqual({ hello: 'world' });
  });

  it('expires a value after its TTL elapses', async () => {
    jest.useFakeTimers();
    try {
      const cache = new MemoryCacheService();
      await cache.set('key', 'value', 1);
      expect(await cache.get('key')).toBe('value');

      jest.advanceTimersByTime(1_001);
      expect(await cache.get('key')).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it('del() removes a stored value', async () => {
    const cache = new MemoryCacheService();
    await cache.set('key', 'value', 60);
    await cache.del('key');
    await expect(cache.get('key')).resolves.toBeUndefined();
  });
});
