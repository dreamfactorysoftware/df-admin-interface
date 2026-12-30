import { Observable, catchError, forkJoin, map, of, timeout } from 'rxjs';
import {
  MaskingOverview,
  ServiceTables,
} from '../adf-data-masking/data-masking.types';
import { classDef } from '../adf-data-masking/data-masking.catalog';
import { RealValues, readersOf } from '../shared/access/real-values';
import { getsReal } from '../shared/access/values-state';
import { DatabaseState, MaskingState } from './compliance-truth';

/** A database that no scan read this lately is looked at once more: baselines
 *  ask for a scan every 30 days. */
const RECENT_SCAN_MS = 20 * 86_400_000;
const WAIT_MS = 15_000;

/** The checks that ask about somebody who gets real values as it is. */
function concernsOf(values: RealValues): string[] {
  const real = readersOf(values).filter(c => getsReal(c));
  const some = (...kinds: string[]) => real.some(c => kinds.includes(c.kind));
  return [
    ...(some('agent', 'agent_as_admin') ? ['access.ai'] : []),
    ...(some('admins') ? ['access.admins_all', 'access.grant_expiry'] : []),
    ...(real.some(
      c =>
        c.roleId !== null &&
        c.reads.some(({ columns }) =>
          columns.some(
            one =>
              one.gets === 'real' &&
              !one.waits &&
              (!one.class || classDef(one.class)?.tier === 'restricted')
          )
        )
    )
      ? ['access.roles_restricted']
      : []),
  ];
}

/** What the checks depend on, for every page that shows them. Null when masking
 *  could not be read. */
export function maskingState(
  overview: MaskingOverview | null | undefined,
  databases: DatabaseState[] | null,
  values?: RealValues | null
): MaskingState | null {
  if (!overview?.mode) return null;
  const { mode, scan, counts } = overview;
  const more = values?.byCaller ? { concerns: concernsOf(values) } : {};
  // An unreadable scan history is not "nothing was scanned".
  if (scan?.unknown) return { mode, columns: -1, databases, ...more };
  const { masked = 0, review = 0, clear = 0 } = counts ?? {};
  return {
    mode,
    columns: Math.max(masked + review + clear, scan?.columns ?? 0),
    databases,
    ...more,
  };
}

/** Databases that may have no tables, so that there is nothing to scan. */
export function maybeEmpty(
  services: ServiceTables[],
  now = Date.now()
): string[] {
  return services
    .filter(
      s =>
        !s.tables?.length &&
        !s.scanError &&
        !s.scanUnknown &&
        (!s.scannedAt || Date.parse(s.scannedAt) < now - RECENT_SCAN_MS)
    )
    .map(s => s.service);
}

/**
 * The databases behind the checks about scanning. One without tables has
 * nothing to scan, like the one every installation starts with; only where that
 * is possible it is asked. Null when none had to be: the server's answer stands.
 */
export function readDatabases(
  services: ServiceTables[],
  tableCount: (service: string) => Observable<number>
): Observable<DatabaseState[] | null> {
  const ask = maybeEmpty(services);
  if (!ask.length) return of(null);
  return forkJoin(
    ask.map(name =>
      tableCount(name).pipe(
        timeout(WAIT_MS),
        map(count => (count === 0 ? name : null)),
        catchError(() => of(null))
      )
    )
  ).pipe(
    map(empty =>
      services.map(s => ({
        scannedAt: s.scannedAt ?? null,
        unsure: !!s.scanError || !!s.scanUnknown,
        empty: empty.includes(s.service),
      }))
    )
  );
}
