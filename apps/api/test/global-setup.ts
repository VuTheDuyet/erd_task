import { execSync } from 'child_process';
import { config } from 'dotenv';
import { join } from 'path';

// Runs once before the whole e2e suite (all workers). Makes sure the test
// database's schema is current, so a stale migration state never causes
// confusing test failures unrelated to the code under test.
export default async function globalSetup(): Promise<void> {
  const rootDir = join(__dirname, '..', '..', '..');
  const rootEnv = config({ path: join(rootDir, '.env') }).parsed;
  const testDatabaseUrl = rootEnv?.DATABASE_URL_TEST ?? process.env.DATABASE_URL_TEST;
  if (!testDatabaseUrl) {
    throw new Error('DATABASE_URL_TEST must be set in the repo-root .env to run the e2e suite');
  }

  execSync(`npx prisma migrate deploy --schema="${join(rootDir, 'prisma', 'schema.prisma')}"`, {
    cwd: rootDir,
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    stdio: 'inherit',
  });
}
