import { MaskingOverview, ServiceTables } from '../data-masking.types';
import { MaskingImpact } from '../masking-impact';

export type StatusNext = 'turnOn' | 'review' | 'scan' | 'database';

export interface DmStatus {
  light: 'ok' | 'warn' | 'open' | 'idle';
  /** Text keys under dataMasking.status. */
  title: string;
  who?: string;
  detail?: string;
  next?: StatusNext;
  columns: number;
  callers: number;
  review: number;
}

/** What is true about personal data right now, and the one next step. */
export function dmStatus(
  overview: MaskingOverview,
  services: ServiceTables[],
  impact: MaskingImpact | null
): DmStatus | null {
  const { mode, scan, counts, coverage } = overview;
  if (scan.unknown || services.some(s => s.scanUnknown)) return null;
  const columns = counts.masked + counts.review;
  const total = columns + counts.clear;
  const base = { columns, callers: 0, review: counts.review };
  const real = mode === 'on' ? undefined : mode;

  if (!total) {
    const none =
      coverage && !coverage.covered.length && !services.length
        ? 'noDatabase'
        : null;
    // A scan on record may be of databases that are gone.
    const scanned = services.length
      ? services.some(s => s.scannedAt || s.scanError || s.tables.length)
      : !!scan.finishedAt;
    return {
      ...base,
      light: 'idle',
      title: none ?? (scanned ? 'nothingRead' : 'neverScanned'),
      detail: real,
      next: none || scanned ? 'database' : 'scan',
    };
  }
  if (!columns) {
    return { ...base, light: 'idle', title: 'noneFound', detail: real };
  }

  const callers = impact?.callers ?? null;
  if (mode === 'on') {
    const keep = callers?.filter(c => c.real.length).length ?? 0;
    return {
      ...base,
      light: 'ok',
      title: 'masked',
      who: keep ? 'keep' : undefined,
      callers: keep,
      next: counts.review ? 'review' : undefined,
    };
  }
  return {
    ...base,
    light: callers?.length ? 'open' : 'warn',
    title: 'holds',
    // Still being looked up: nothing yet, rather than "nobody".
    who: !impact
      ? undefined
      : !callers
        ? 'unknown'
        : callers.length
          ? callers.some(
              c => c.real.length + c.masked.length === impact.columns.length
            )
            ? 'read'
            : 'readSome'
          : 'nobody',
    callers: callers?.length ?? 0,
    detail: real,
    next: counts.review ? 'review' : 'turnOn',
  };
}
