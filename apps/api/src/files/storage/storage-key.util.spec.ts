import { buildStorageKey } from './storage-key.util';

describe('buildStorageKey', () => {
  it('follows the {companyId}/{requestId}/{uuid}-{originalName} layout', () => {
    const key = buildStorageKey('company-1', 'request-1', 'invoice.pdf');
    const parts = key.split('/');
    expect(parts).toHaveLength(3);
    expect(parts[0]).toBe('company-1');
    expect(parts[1]).toBe('request-1');
    expect(parts[2]).toMatch(/^[0-9a-f-]{36}-invoice\.pdf$/);
  });

  it('strips path separators from the original file name so it cannot escape the key segment', () => {
    const key = buildStorageKey('c', 'r', '../../etc/passwd');
    // Exactly 3 "/"-delimited segments (companyId/requestId/uuid-name) —
    // an attacker-controlled name can't inject extra path segments since
    // every "/" or "\" in it gets replaced.
    expect(key.split('/')).toHaveLength(3);
    expect(key.split('/')[2]).not.toMatch(/[/\\]/);
  });

  it('produces a different key for the same inputs on repeated calls', () => {
    const a = buildStorageKey('c', 'r', 'same.txt');
    const b = buildStorageKey('c', 'r', 'same.txt');
    expect(a).not.toBe(b);
  });
});
