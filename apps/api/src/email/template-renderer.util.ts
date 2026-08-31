import { readFileSync } from 'fs';
import { join } from 'path';
import * as ejs from 'ejs';
import { EmailTemplate } from './email.interface';

// Templates live in src/email/templates at dev/test time (ts-jest runs
// .ts directly) and dist/email/templates once built — nest build copies
// non-.ts assets alongside compiled output is NOT automatic, so this
// resolves relative to the source tree explicitly rather than __dirname,
// matching the same cwd-independence concern as STORAGE_LOCAL_DIR
// (see local-disk-storage.service.ts).
const TEMPLATES_DIR = join(__dirname, '..', '..', 'src', 'email', 'templates');

export function renderEmailTemplate(template: EmailTemplate, data: Record<string, unknown>): string {
  const filePath = join(TEMPLATES_DIR, `${template}.ejs`);
  const source = readFileSync(filePath, 'utf8');
  return ejs.render(source, data);
}
