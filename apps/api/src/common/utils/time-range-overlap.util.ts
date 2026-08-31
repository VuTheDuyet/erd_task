export interface TimeRange {
  start: Date;
  // null means open-ended (an active timer that hasn't stopped yet) — for
  // overlap purposes this is treated as extending to the maximum
  // representable Date, so anything starting after `start` is considered
  // to overlap with it.
  end: Date | null;
}

const OPEN_ENDED = new Date(8_640_000_000_000_000);

// Real overlap check on the actual time range, not just a coincidental
// matching start timestamp — this is what the Phase 6 plan uses instead
// of the misleading `@@unique([userId, startedAt])` the prompt suggested
// (that constraint blocks two entries starting at the same instant, not
// two entries whose ranges genuinely overlap). Used by TimeEntriesService
// to reject a new/updated entry that overlaps an existing one for the
// same user.
export function rangesOverlap(a: TimeRange, b: TimeRange): boolean {
  const aEnd = a.end ?? OPEN_ENDED;
  const bEnd = b.end ?? OPEN_ENDED;
  return a.start < bEnd && b.start < aEnd;
}

export function hasOverlap(candidate: TimeRange, existing: TimeRange[]): boolean {
  return existing.some((range) => rangesOverlap(candidate, range));
}
