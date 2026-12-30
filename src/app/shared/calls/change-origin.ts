import type { LoggedChange } from './calls.types';

/** As data masking notes what it did, with the person who asked for it. */
export interface MaskingNote {
  at: Date;
  kind: string;
  actor: string | null;
  text: string;
}

/** The two notes of one switch are written in the same moment. */
const SAME_MS = 5_000;
/** No scan runs longer than this. */
const SCAN_MS = 24 * 3_600_000;

/** A scan runs in the background, where the server sees no person. */
export const mayBeOfScan = ({
  type,
  actor,
  via,
  changes,
}: LoggedChange): boolean =>
  type === 'masking' &&
  !actor &&
  via === 'console' &&
  changes.some(({ field, new: now }) => field === 'mode' && now === 'preview');

/**
 * Gives a switch that a scan made to the person who started that scan. Only
 * where data masking itself says that it was the scan.
 */
export function creditScan(
  change: LoggedChange,
  notes: MaskingNote[]
): LoggedChange {
  if (!mayBeOfScan(change)) return change;
  const at = change.at.getTime();
  const byScan = notes.some(
    note =>
      note.kind === 'mode' &&
      /after the first scan/i.test(note.text) &&
      Math.abs(note.at.getTime() - at) <= SAME_MS
  );
  if (!byScan) return change;
  const started = notes
    .filter(
      note =>
        note.kind === 'scan' &&
        /^scan started/i.test(note.text) &&
        note.at.getTime() <= at + SAME_MS &&
        at - note.at.getTime() < SCAN_MS
    )
    .sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  const actor = started?.actor === 'System' ? null : (started?.actor ?? null);
  return { ...change, actor, via: 'scan' };
}

/**
 * A CORS entry is known by the origin it lets in; its path is nearly always
 * the same. An edit of something else has the origin only in an earlier or
 * later change.
 */
export function nameCors(rows: LoggedChange[]): LoggedChange[] {
  const origins = new Map<string, string>();
  const originOf = ({ changes }: LoggedChange) => {
    const found = changes.find(({ field }) => field === 'origin');
    const origin = found?.new ?? found?.old;
    return typeof origin === 'string' && origin ? origin : null;
  };
  for (const row of rows) {
    const origin = row.type === 'cors' && originOf(row);
    if (origin) origins.set(`${row.recordId}`, origin);
  }
  return origins.size
    ? rows.map(row => {
        const origin =
          row.type === 'cors' &&
          (originOf(row) ?? origins.get(`${row.recordId}`));
        return origin ? { ...row, name: origin } : row;
      })
    : rows;
}
