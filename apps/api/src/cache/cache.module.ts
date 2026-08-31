import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CACHE_SERVICE } from './cache.interface';
import { cacheServiceFactory } from './cache.factory';
import { MemoryCacheService } from './memory-cache.service';

@Global()
@Module({
  providers: [
    MemoryCacheService,
    {
      provide: CACHE_SERVICE,
      inject: [ConfigService, MemoryCacheService],
      useFactory: cacheServiceFactory,
    },
  ],
  exports: [CACHE_SERVICE, MemoryCacheService],
})
export class CacheModule {}
