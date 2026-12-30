import type { AccessUsageRow } from '../types/access-usage';
import { knowsTests } from '../calls/console-mark';
import { URLS } from '../constants/urls';
import { parseDfDate } from '../utilities/access-usage';
import { systemWrites$ } from '../utilities/system-writes';

/**
 * Calls these pages made with somebody's key, to show what it gets. The server
 * counts them in the requests of the last 30 days like any other, and an older
 * one as the last use, too, so they are taken out where usage is read.
 */
export interface OwnCalls {
  /** How many the server counted as requests of the key. */
  counted: number;
  /** When it turned one of them down: the last time, or the time nearest to
   *  the refusal somebody asks about. */
  refusedAt: Date | null;
  /** Nobody had used the key before these calls. */
  first: boolean;
}

const STORE = 'ownCalls';
/** Usage is counted over 30 days. */
const KEEP_MS = 30 * 86_400_000;
/** The server's clock and ours, and the way there. */
const SAME_MS = 15_000;

/** One look at a page can cause several refusals in a row. */
const KEEP_REFUSALS = 30;

type Stored = {
  counted: number;
  refusals?: number[];
  first: boolean;
  at: number;
};

function read(): Record<string, Stored> {
  try {
    const all = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<
      string,
      Stored
    >;
    return Object.fromEntries(
      Object.entries(all).filter(([, c]) => Date.now() - c.at < KEEP_MS)
    );
  } catch {
    return {};
  }
}

export function ownCalls(keyId: number, near?: Date | null): OwnCalls {
  const c = read()[keyId];
  const refusals = c?.refusals ?? [];
  const to = near?.getTime() ?? Date.now();
  const refused = refusals.reduce<number | null>(
    (best, at) =>
      best === null || Math.abs(at - to) <= Math.abs(best - to) ? at : best,
    null
  );
  return {
    counted: c?.counted ?? 0,
    refusedAt: refused === null ? null : new Date(refused),
    first: !!c?.first,
  };
}

/** `neverUsed`: as the server had it before the call. */
export function noteOwnCall(
  keyId: number,
  status: number,
  neverUsed = false
): void {
  if (!status) return;
  const all = read();
  const before = all[keyId];
  // A refusal is recorded, but not among the requests.
  const refused = status === 401 || status === 403;
  all[keyId] = {
    counted: (before?.counted ?? 0) + (refused ? 0 : 1),
    refusals: [
      ...(before?.refusals ?? []),
      // A server that knows tests does not name this one as the last refusal.
      ...(refused && !knowsTests() ? [Date.now()] : []),
    ].slice(-KEEP_REFUSALS),
    first: before?.first || neverUsed,
    at: Date.now(),
  };
  try {
    localStorage.setItem(STORE, JSON.stringify(all));
  } catch {
    // Without storage the calls count as the key's own.
  }
  systemWrites$.next(URLS.ACCESS_USAGE);
}

/** The usage of a key without the calls made from here. */
export function withoutOwnCalls(row: AccessUsageRow): AccessUsageRow {
  const deniedAt = parseDfDate(row.lastDeniedAt);
  const own = ownCalls(row.subjectId, deniedAt);
  const denied = deniedAt?.getTime() ?? 0;
  const ownRefusal =
    !!denied &&
    !!own.refusedAt &&
    Math.abs(own.refusedAt.getTime() - denied) < SAME_MS;
  if (!own.counted && !ownRefusal) return row;
  const requests30d =
    row.requests30d === null
      ? null
      : Math.max(0, row.requests30d - own.counted);
  const unused = own.first && requests30d === 0;
  return {
    ...row,
    requests30d,
    ...(ownRefusal && { lastDeniedAt: null, disabledButAttempted: false }),
    ...(unused && {
      neverUsed: true,
      lastUsedAt: null,
      lastService: null,
      lastStatus: null,
      topServices: [],
    }),
  };
}
