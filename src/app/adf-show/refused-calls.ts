import type { Summary } from '../shared/calls/calls.types';
import { recordedSince } from '../shared/calls/call-words';

export const REFUSED_DAYS = 7;

/** The refused calls of one caller, and the last of them. */
export interface RefusedCalls {
  keyId: number;
  name: string;
  calls: number;
  last: { at: Date; service: string; table: string | null } | null;
}

/**
 * What the log has about refusals of these keys, most first. Tests made from
 * this interface are not in it. `since`: from when on, where the log began later
 * than the time that was asked about.
 */
export function refusedOf(
  summary: Summary | null,
  keyIds: readonly number[],
  asked: Date
): { rows: RefusedCalls[]; since: Date | null } {
  const found = new Map<number, RefusedCalls>();
  for (const row of summary?.rows ?? []) {
    const { appId, refused, caller, lastRefusedAt: at } = row;
    if (!refused || appId === null || !keyIds.includes(appId)) continue;
    // The number of a deleted key can belong to another one now.
    if (row.keyDeleted) continue;
    const one = found.get(appId) ?? {
      keyId: appId,
      name: caller ?? '',
      calls: 0,
      last: null,
    };
    one.calls += refused;
    if (at && (!one.last || at > one.last.at)) {
      one.last = {
        at,
        service: row.lastRefusedService ?? row.service,
        table: row.lastRefusedTable ?? row.table,
      };
    }
    found.set(appId, one);
  }
  const known = summary && recordedSince(summary);
  return {
    rows: [...found.values()].sort((a, b) => b.calls - a.calls),
    since: known && known > asked ? known : null,
  };
}
