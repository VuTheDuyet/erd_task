import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { STORAGE_SERVICE } from './storage.interface';
import { storageServiceFactory } from './storage.factory';
import { LocalDiskStorageService } from './local-disk-storage.service';

@Global()
@Module({
  providers: [
    // Also exposed under its own concrete class, independent of which
    // driver STORAGE_DRIVER selects: the public raw-download route needs
    // its verifySignedRequest()/downloadFile(), which isn't part of the
    // shared IStorageService contract (MinIO's presigned URLs point
    // directly at MinIO and never hit that route at all). Constructed by
    // Nest's DI so the factory below can reuse this exact instance — see
    // storage.factory.ts.
    LocalDiskStorageService,
    {
      provide: STORAGE_SERVICE,
      inject: [ConfigService, LocalDiskStorageService],
      useFactory: storageServiceFactory,
    },
  ],
  exports: [STORAGE_SERVICE, LocalDiskStorageService],
})
export class StorageModule {}
