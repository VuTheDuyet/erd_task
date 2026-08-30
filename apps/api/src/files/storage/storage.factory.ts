import { ConfigService } from '@nestjs/config';
import { IStorageService } from './storage.interface';
import { LocalDiskStorageService } from './local-disk-storage.service';
import { MinioStorageService } from './minio-storage.service';

export function storageServiceFactory(config: ConfigService): IStorageService {
  const driver = config.get<string>('STORAGE_DRIVER') ?? 'local';
  switch (driver) {
    case 'minio':
      return new MinioStorageService(config);
    case 'local':
      return new LocalDiskStorageService(config);
    default:
      throw new Error(`Unknown STORAGE_DRIVER: "${driver}" (expected "local" or "minio")`);
  }
}
