import { isAllowedMimeType, parseAllowedMimeTypes } from './mime-whitelist.util';

describe('parseAllowedMimeTypes', () => {
  it('splits and trims a comma-separated list', () => {
    expect(parseAllowedMimeTypes('image/png, application/pdf ,text/plain')).toEqual([
      'image/png',
      'application/pdf',
      'text/plain',
    ]);
  });

  it('returns an empty list for an empty string', () => {
    expect(parseAllowedMimeTypes('')).toEqual([]);
  });
});

describe('isAllowedMimeType', () => {
  const allowed = parseAllowedMimeTypes('image/png,application/pdf');

  it('accepts a whitelisted type', () => {
    expect(isAllowedMimeType('image/png', allowed)).toBe(true);
  });

  it('rejects a type not on the list', () => {
    expect(isAllowedMimeType('application/x-msdownload', allowed)).toBe(false);
  });
});
