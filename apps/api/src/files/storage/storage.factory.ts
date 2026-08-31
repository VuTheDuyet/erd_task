import { ConfigService } from '@nestjs/config';
import { IStorageService } from './storage.interface';
import { LocalDiskStorageService } from './local-disk-storage.service';
import { MinioStorageService } from './minio-storage.service';

// Takes the DI-managed LocalDiskStorageService instance (not `new`s one)
// so that when STORAGE_DRIVER=local, STORAGE_SERVICE and the
// LocalDiskStorageService provider injected directly elsewhere (e.g.
// FilesController's raw-download route) resolve to the *same* object —
// see queue.factory.ts for the exact bug this pattern avoids.
export function storageServiceFactory(
  config: ConfigService,
  localDiskStorageService: LocalDiskStorageService,
): IStorageService {
  const driver = config.get<string>('STORAGE_DRIVER') ?? 'local';
  switch (driver) {
    case 'minio':
      return new MinioStorageService(config);
    case 'local':
      return localDiskStorageService;
    default:
      throw new Error(`Unknown STORAGE_DRIVER: "${driver}" (expected "local" or "minio")`);
  }
}
