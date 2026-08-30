import { config } from 'dotenv';
import { join } from 'path';

// Runs once per Jest worker, before any test module (and therefore
// AppModule/ConfigModule) is imported. Loads the repo-root .env, then
// forces DATABASE_URL to point at the dedicated test database — dotenv
// never overrides an already-set process.env key, so this assignment wins
// over whatever AppModule's own ConfigModule.forRoot loads afterwards.
// This is what keeps the e2e suite from ever touching erd_task_dev.
const rootEnv = config({ path: join(__dirname, '..', '..', '..', '.env') }).parsed;

const testDatabaseUrl = rootEnv?.DATABASE_URL_TEST ?? process.env.DATABASE_URL_TEST;
if (!testDatabaseUrl) {
  throw new Error('DATABASE_URL_TEST must be set in the repo-root .env to run the e2e suite');
}
process.env.DATABASE_URL = testDatabaseUrl;
process.env.NODE_ENV = 'test';

// Keep the e2e suite's file writes out of the real dev storage folder
// (apps/api/storage) — resolved the same way (relative to apps/api root,
// not cwd) by LocalDiskStorageService.
process.env.STORAGE_DRIVER = 'local';
process.env.STORAGE_LOCAL_DIR = 'storage-test';
// Small on purpose so the 413 test case doesn't need a slow multi-MB upload.
process.env.STORAGE_MAX_FILE_SIZE = '2000';
