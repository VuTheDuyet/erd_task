import { randomUUID } from 'crypto';

// {companyId}/{requestId}/{uuid}-{originalName} — matches the layout in
// the Phase 4 prompt. The uuid prefix guarantees no collision even if two
// people upload a file with the same name to the same request.
export function buildStorageKey(companyId: string, requestId: string, originalName: string): string {
  const safeName = originalName.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${companyId}/${requestId}/${randomUUID()}-${safeName}`;
}
