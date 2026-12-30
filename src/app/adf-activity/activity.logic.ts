import { Change, KeyUse } from '../shared/news/news.types';
import { RECORDS } from '../shared/news/records';
import { CallCount, countOf } from '../shared/calls/call-counts';
import type { Call, Used } from '../shared/calls/calls.types';
import {
  askedFor,
  personalIn,
  callerName,
  keyNeedsLook,
  ownPage,
  pathOf,
} from '../shared/calls/call-words';

export { shortTime } from '../shared/calls/when';

export type KeyFilter = 'all' | 'today' | 'refused' | 'unused';

export function matchesKey(key: KeyUse, filter: KeyFilter, now: Date): boolean {
  switch (filter) {
    case 'today':
      return key.lastUsedAt?.toDateString() === now.toDateString();
    case 'refused':
      return !!key.lastDeniedAt;
    case 'unused':
      return !key.lastUsedAt;
    default:
      return true;
  }
}

export function needsLook(key: KeyUse, now: Date): boolean {
  return (
    !key.builtIn &&
    keyNeedsLook(
      {
        ...key,
        refusedAt: key.others.lastDeniedAt,
        open: key.refusalOpen,
      },
      now.getTime()
    )
  );
}

/** Those that need a look, then the latest call. */
export function sortKeys(keys: KeyUse[], now: Date): KeyUse[] {
  const rank = (k: KeyUse) => (needsLook(k, now) ? 0 : k.builtIn ? 2 : 1);
  const time = (k: KeyUse) => k.lastUsedAt?.getTime() ?? 0;
  return [...keys].sort(
    (a, b) =>
      rank(a) - rank(b) || time(b) - time(a) || a.name.localeCompare(b.name)
  );
}

export function changeWords(c: Change): string {
  if (c.said) return c.said;
  return `${c.action[0].toUpperCase()}${c.action.slice(1)} ${
    RECORDS[c.type].one
  }`;
}

/** Rows for a spreadsheet. Cells are always written as text. */
export function toCsv(rows: Array<Array<string | number | null>>): string {
  return rows
    .map(row =>
      row
        .map(cell => {
          const text = String(cell ?? '');
          const safe =
            typeof cell === 'string' && /^[=+\-@\t\r]/.test(text)
              ? `'${text}`
              : text;
          return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
        })
        .join(',')
    )
    .join('\r\n');
}

/** The date as the server writes it, in UTC. */
export function utc(date: Date | null): string {
  return date ? date.toISOString().slice(0, 19).replace('T', ' ') : '';
}

// ─── Single calls ───────────────────────────────────────────────────────

export type Period = 1 | 7 | 30 | 90;

export const periodStart = (days: Period, now = new Date()): Date =>
  new Date(now.getTime() - days * 86_400_000);

export interface Total extends CallCount {
  id: string;
  name: string;
  appId: number | null;
  userId: number | null;
  service: string | null;
  /** The key was deleted; another one can have its number now. */
  keyDeleted?: boolean;
}

/** Per key or per API, busiest first. */
export function totals(used: Used[], by: 'key' | 'api'): Total[] {
  const all = new Map<string, Used[]>();
  for (const row of used) {
    const id =
      by === 'api'
        ? row.service
        : `${row.appId ?? `${row.userId ?? ''}/${row.caller ?? ''}`}${row.keyDeleted ? '/deleted' : ''}`;
    all.set(id, [...(all.get(id) ?? []), row]);
  }
  return [...all]
    .map(([id, rows]): Total => {
      const { service, caller, appId, userId, keyDeleted } = rows[0];
      return {
        id,
        ...countOf(rows),
        ...(by === 'api'
          ? { name: service, service, appId: null, userId: null }
          : {
              name:
                ownPage(rows[0]) ||
                caller ||
                (appId === null ? 'Without a known key' : `Key ${appId}`),
              service: null,
              appId,
              ...(keyDeleted && { keyDeleted }),
              userId: appId === null ? (userId ?? null) : null,
            }),
      };
    })
    .filter(({ calls }) => calls)
    .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
}

const HEAD = [
  'Time (UTC)',
  'Caller',
  'Person',
  'Agent',
  'Role',
  'Method',
  'Path',
  'Table',
  'Status',
  'Outcome',
  'Reason',
  'Error',
  'Asked for',
  'Rows',
  'Personal fields covered',
  'Personal fields with real values',
  'Personal fields not given',
  'Milliseconds',
  'Address',
  'Tool',
  'Request number',
  'Test from this interface',
];

/** Null is not the same as none. */
const fields = (names: string[] | null | undefined) =>
  names ? names.join(' ') || 'none' : 'not known';

export function callRows(calls: Call[]): Array<Array<string | number | null>> {
  return [
    HEAD,
    ...calls.map(call => [
      utc(call.at),
      callerName(call),
      call.user,
      call.agent,
      call.role,
      call.verb,
      pathOf(call),
      call.table,
      call.status,
      call.outcome,
      call.reason,
      call.error,
      askedFor(call),
      call.rows,
      fields(personalIn(call)?.covered ?? call.maskedFields),
      fields(call.realFields),
      fields(call.noneFields),
      call.durationMs,
      call.clientIp,
      call.tool ? `${call.tool.name}, ${call.tool.server}` : null,
      call.traceId,
      call.console ? 'yes' : 'no',
    ]),
  ];
}
