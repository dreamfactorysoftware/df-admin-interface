import { RealValues } from 'src/app/shared/access/real-values';
import { newKeysMasked, stateOfAll } from 'src/app/shared/access/values-state';
import {
  Decided,
  NOTHING_DECIDED,
  realColumns,
} from 'src/app/shared/decisions/decisions.logic';
import { MaskingOverview, ServiceTables } from '../data-masking.types';

export type StatusNext = 'review' | 'scan' | 'database';

export interface DmStatus {
  /** Open: somebody gets real values that nobody chose. Idle: nothing is
   *  wrong, and it is not finished either. */
  light: 'ok' | 'open' | 'idle';
  /** `holds`: there is personal data, and the sentence says who gets it. */
  title: 'holds' | 'noneFound' | 'nothingRead' | 'neverScanned' | 'noDatabase';
  next?: StatusNext;
  /** Columns that go out as stored and that nobody has decided about; where
   *  nobody can say who gets what, all that wait for a decision. */
  review: number;
}

/** What is true about personal data right now, and the one next step. */
export function dmStatus(
  overview: MaskingOverview,
  services: ServiceTables[],
  /** Undefined while it is being read. */
  values: RealValues | null | undefined,
  decided: Decided = NOTHING_DECIDED,
  /** One API; undefined: all of them. */
  service?: string,
  /** As the list of columns counts them, where it is there. */
  waiting = overview.groups?.decide ?? overview.counts.review
): DmStatus | null {
  const all = values && stateOfAll(values, service);
  const review = all ? all.check.length : waiting;
  const { scan, counts, coverage } = overview;
  if (scan.unknown || services.some(s => s.scanUnknown)) return null;

  if (!counts.masked && !counts.review && !counts.clear) {
    const none =
      coverage && !coverage.covered.length && !services.length
        ? 'noDatabase'
        : null;
    // A scan on record may be of databases that are gone.
    const scanned = services.length
      ? services.some(s => s.scannedAt || s.scanError || s.tables.length)
      : !!scan.finishedAt;
    return {
      review,
      light: 'idle',
      title: none ?? (scanned ? 'nothingRead' : 'neverScanned'),
      next: none || scanned ? 'database' : 'scan',
    };
  }
  const next = review ? ('review' as const) : undefined;
  if (!counts.masked && !counts.review) {
    return { review, light: 'idle', title: 'noneFound', next };
  }
  const open = values && realColumns(values, decided, service).open.length;
  const settled =
    values &&
    !review &&
    !waiting &&
    newKeysMasked(values, service) &&
    all?.state !== 'real';
  return {
    review,
    title: 'holds',
    next,
    light: open ? 'open' : settled ? 'ok' : 'idle',
  };
}
