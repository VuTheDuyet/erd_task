import { toCsv } from './csv.util';

describe('toCsv', () => {
  it('returns an empty string for no rows', () => {
    expect(toCsv([])).toBe('');
  });

  it('renders a header row followed by one line per row', () => {
    const csv = toCsv([
      { user: 'Ada', seconds: 3600 },
      { user: 'Bob', seconds: 1800 },
    ]);
    expect(csv).toBe('user,seconds\nAda,3600\nBob,1800');
  });

  it('quotes a field containing a comma', () => {
    const csv = toCsv([{ title: 'Fix bug, urgent', seconds: 60 }]);
    expect(csv).toBe('title,seconds\n"Fix bug, urgent",60');
  });

  it('doubles embedded quotes', () => {
    const csv = toCsv([{ note: 'She said "ok"' }]);
    expect(csv).toBe('note\n"She said ""ok"""');
  });

  it('quotes a field containing a newline', () => {
    const csv = toCsv([{ note: 'line1\nline2' }]);
    expect(csv).toBe('note\n"line1\nline2"');
  });
});
