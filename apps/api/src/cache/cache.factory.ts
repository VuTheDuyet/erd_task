import { ConfigService } from '@nestjs/config';
import { ICacheService } from './cache.interface';
import { MemoryCacheService } from './memory-cache.service';
import { RedisCacheService } from './redis-cache.service';

// Takes the DI-managed MemoryCacheService instance (not `new`s one) so
// that when CACHE_DRIVER=memory, CACHE_SERVICE and the MemoryCacheService
// provider resolve to the *same* object — MemoryCacheService holds
// meaningful state (the cached entries themselves). Two separate
// instances would mean whatever writes to the cache via CACHE_SERVICE is
// invisible to anything reading MemoryCacheService directly. See
// queue.factory.ts (Phase 5) for the bug this pattern avoids.
export function cacheServiceFactory(
  config: ConfigService,
  memoryCacheService: MemoryCacheService,
): ICacheService {
  const driver = config.get<string>('CACHE_DRIVER') ?? 'memory';
  switch (driver) {
    case 'redis':
      return new RedisCacheService(config);
    case 'memory':
      return memoryCacheService;
    default:
      throw new Error(`Unknown CACHE_DRIVER: "${driver}" (expected "memory" or "redis")`);
  }
}
