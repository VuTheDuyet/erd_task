import { Injectable } from '@nestjs/common';
import { ICacheService } from './cache.interface';

interface Entry {
  value: unknown;
  expiresAt: number;
}

// Default driver in this environment (no Redis available). A real,
// TTL-respecting cache backed by an in-process Map — not a stub: entries
// genuinely expire, and DashboardService gets genuinely faster on a
// cache hit within the TTL window, same as it would with Redis.
@Injectable()
export class MemoryCacheService implements ICacheService {
  private readonly store = new Map<string, Entry>();

  async get<T>(key: string): Promise<T | undefined> {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    return entry.value as T;
  }

  async set<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
    this.store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }
}
