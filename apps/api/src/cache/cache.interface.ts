// Shared contract for every cache backend — MemoryCacheService here (no
// Redis in this environment), RedisCacheService for real deployments.
// DashboardService only ever talks to this interface.
export interface ICacheService {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

export const CACHE_SERVICE = 'CACHE_SERVICE';
