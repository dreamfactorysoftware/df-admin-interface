/** A visit ends after this long without use. */
export const VISIT_GAP = 30 * 60_000;

/** What is kept per admin, so that a reload or a second tab is no new visit. */
export interface VisitRecord {
  /** Start of this visit and its last sign of use, in ms. */
  start: number;
  seen: number;
  /** When the visit before this one ended. */
  previous: number | null;
  /** Keys that had been used by then, and those that have been by now. */
  used: number[] | null;
  usedNow: number[] | null;
}

export function stepVisit(rec: VisitRecord | null, now: number): VisitRecord {
  if (!rec?.seen) {
    return { start: now, seen: now, previous: null, used: null, usedNow: null };
  }
  return now - rec.seen > VISIT_GAP
    ? {
        start: now,
        seen: now,
        previous: rec.seen,
        used: rec.usedNow,
        usedNow: rec.usedNow,
      }
    : { ...rec, seen: Math.max(now, rec.seen) };
}
