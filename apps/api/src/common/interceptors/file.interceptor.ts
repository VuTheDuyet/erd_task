import { ConfigService } from '@nestjs/config';
import { MulterModuleOptions } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';

// Shared Multer config for every file-upload route (messages + files
// modules), wired up via MulterModule.registerAsync — the same
// DI-driven-config pattern as JwtModule.registerAsync in app.module.ts,
// which avoids depending on module-evaluation order the way a statically
// computed options object read from process.env at import time would.
//
// storage: memoryStorage() is required here, not optional — both
// IStorageService implementations read file.buffer, which Multer's
// default disk storage never populates.
export function buildMulterOptions(config: ConfigService): MulterModuleOptions {
  const maxFileSize = Number(config.get<string>('STORAGE_MAX_FILE_SIZE') ?? 20 * 1024 * 1024);
  return {
    storage: memoryStorage(),
    limits: { fileSize: maxFileSize },
  };
}
