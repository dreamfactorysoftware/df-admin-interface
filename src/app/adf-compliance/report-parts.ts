import type { ActivityEvent } from '../adf-data-masking/data-masking.types';
import {
  Observable,
  catchError,
  defer,
  of,
  retry,
  tap,
  timeout,
  timer,
} from 'rxjs';
import { ReaderSources } from '../adf-data-explorer/table-readers';

/** What the report is made of, in the order it is named when it is missing.
 *  Some of the names are those of the server. */
export const REPORT_PARTS = [
  'checks',
  'columns',
  'readers',
  'people',
  'settings',
  'inventory',
  'databases',
  'scan_history',
  'decisions',
  'reads',
  'activity',
  'log',
] as const;
export type ReportPart = (typeof REPORT_PARTS)[number];

const WAIT_MS = 30_000;
const AGAIN_MS = 1_000;

/**
 * Reads one part with a time of its own, and once more by itself when it fails
 * or is not whole. Answers what there is in the end; null for nothing.
 */
export function askedTwice<T>(
  read: () => Observable<T>,
  whole: (value: T) => boolean = () => true
): Observable<T | null> {
  return defer(() => {
    let last: T | null = null;
    return defer(read).pipe(
      timeout(WAIT_MS),
      tap(value => {
        last = value;
        if (!whole(value)) throw new Error('not whole');
      }),
      retry({ count: 1, delay: () => timer(AGAIN_MS) }),
      catchError(() => of(last))
    );
  });
}

/** Everybody was read who can have a line in the report. */
export const allReaders = (s: ReaderSources): boolean =>
  !!s.values &&
  [s.keys, s.roles, s.people, s.admins, s.agents, s.servers].every(
    list => list !== null
  );

const isTried = (e: ActivityEvent) => !!(e.tried ?? e.undone?.tried);

/** Changes that stood, and those that somebody took back within minutes: they
 *  changed nothing that lasts, and an auditor reads them last. */
export function triedApart(events: ActivityEvent[]): {
  changes: ActivityEvent[];
  tried: ActivityEvent[];
} {
  const all = once(events);
  return {
    changes: all.filter(e => !isTried(e)),
    tried: all.filter(isTried),
  };
}

/** A change that was taken back says so itself, so the line of whoever took it
 *  back is left out. */
export function once(events: ActivityEvent[]): ActivityEvent[] {
  const undone = new Set(
    events
      .filter(e => e.undone)
      .flatMap(e => [e.id, ...(e.entries ?? []).map(({ id }) => id)])
  );
  return events.filter(e => !e.undoes || !undone.has(e.undoes));
}
