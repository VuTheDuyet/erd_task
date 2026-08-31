import { hasOverlap, rangesOverlap } from './time-range-overlap.util';

function d(iso: string): Date {
  return new Date(iso);
}

describe('rangesOverlap', () => {
  it('returns false for two disjoint ranges', () => {
    const a = { start: d('2026-01-01T09:00:00Z'), end: d('2026-01-01T10:00:00Z') };
    const b = { start: d('2026-01-01T10:00:00Z'), end: d('2026-01-01T11:00:00Z') };
    expect(rangesOverlap(a, b)).toBe(false);
  });

  it('returns true when one range starts inside the other', () => {
    const a = { start: d('2026-01-01T09:00:00Z'), end: d('2026-01-01T10:00:00Z') };
    const b = { start: d('2026-01-01T09:30:00Z'), end: d('2026-01-01T11:00:00Z') };
    expect(rangesOverlap(a, b)).toBe(true);
  });

  it('returns true when one range fully contains the other', () => {
    const a = { start: d('2026-01-01T09:00:00Z'), end: d('2026-01-01T12:00:00Z') };
    const b = { start: d('2026-01-01T10:00:00Z'), end: d('2026-01-01T11:00:00Z') };
    expect(rangesOverlap(a, b)).toBe(true);
  });

  it('treats an open-ended (active) range as overlapping anything starting after it', () => {
    const active = { start: d('2026-01-01T09:00:00Z'), end: null };
    const later = { start: d('2026-01-01T10:00:00Z'), end: d('2026-01-01T11:00:00Z') };
    expect(rangesOverlap(active, later)).toBe(true);
  });

  it('two open-ended ranges always overlap', () => {
    const a = { start: d('2026-01-01T09:00:00Z'), end: null };
    const b = { start: d('2026-01-01T10:00:00Z'), end: null };
    expect(rangesOverlap(a, b)).toBe(true);
  });

  it('an open-ended range does not overlap something that already ended before it started', () => {
    const earlier = { start: d('2026-01-01T07:00:00Z'), end: d('2026-01-01T08:00:00Z') };
    const active = { start: d('2026-01-01T09:00:00Z'), end: null };
    expect(rangesOverlap(active, earlier)).toBe(false);
  });
});

describe('hasOverlap', () => {
  it('returns true if the candidate overlaps any entry in the list', () => {
    const existing = [
      { start: d('2026-01-01T09:00:00Z'), end: d('2026-01-01T10:00:00Z') },
      { start: d('2026-01-01T13:00:00Z'), end: d('2026-01-01T14:00:00Z') },
    ];
    const candidate = { start: d('2026-01-01T13:30:00Z'), end: d('2026-01-01T15:00:00Z') };
    expect(hasOverlap(candidate, existing)).toBe(true);
  });

  it('returns false when the candidate fits cleanly between existing entries', () => {
    const existing = [
      { start: d('2026-01-01T09:00:00Z'), end: d('2026-01-01T10:00:00Z') },
      { start: d('2026-01-01T13:00:00Z'), end: d('2026-01-01T14:00:00Z') },
    ];
    const candidate = { start: d('2026-01-01T10:30:00Z'), end: d('2026-01-01T12:00:00Z') };
    expect(hasOverlap(candidate, existing)).toBe(false);
  });

  it('returns false for an empty existing list', () => {
    const candidate = { start: d('2026-01-01T09:00:00Z'), end: null };
    expect(hasOverlap(candidate, [])).toBe(false);
  });
});
