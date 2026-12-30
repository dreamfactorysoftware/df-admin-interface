/** A visit ends after this long without use. */
export const VISIT_GAP = 30 * 60_000;

/** What is kept per admin, so that a reload or a second tab is no new visit. */
export interface VisitRecord {
  /** Start of this visit and its last sign of use, in ms. */
  start: number;
  seen: number;
  /** When the visit before this one ended. */
  previous: number | null;
}

export function stepVisit(rec: VisitRecord | null, now: number): VisitRecord {
  if (!rec?.seen) {
    return { start: now, seen: now, previous: null };
  }
  const { start, seen, previous } = rec;
  return now - seen > VISIT_GAP
    ? { start: now, seen: now, previous: seen }
    : { start, seen: Math.max(now, seen), previous };
}
