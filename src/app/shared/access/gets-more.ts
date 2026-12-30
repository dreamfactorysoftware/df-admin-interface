import type { Rehearsal } from '../rehearsal/rehearsal.types';

const DAYS = 30;

export interface GetsMore {
  callers: Array<{
    name: string;
    /** `table.column` */
    columns: string[];
    /** The same for a text that was held, and then has only parts covered. */
    opened: string[];
    /** In the days that the server counts; null: not known. */
    calls: number | null;
  }>;
  /** Readers that the server did not list one by one. */
  more: number;
  /** So many days of calls. */
  days: number;
}

/** Everybody who gets a column as stored with a change, or can read a text
 *  that was held, and did not before.
 *  A server that does not say how it comes now names nobody. */
export function getsMore({ callers, canRead, callsDays }: Rehearsal): GetsMore {
  const found = new Map<string, GetsMore['callers'][number]>();
  let more = 0;
  for (const {
    table,
    column,
    callers: readers,
    more: rest,
  } of canRead?.columns ?? []) {
    const gain = readers.filter(
      ({ now, then, opens }) =>
        opens || (now && now !== 'real' && then === 'real')
    );
    if (gain.length) more = Math.max(more, rest);
    for (const { kind, id, name, opens } of gain) {
      const key = `${kind}:${id}`;
      const one = found.get(key) ?? {
        name,
        columns: [],
        opened: [],
        calls: callers.find(c => c.kind === kind && c.id === id)?.calls ?? null,
      };
      (opens ? one.opened : one.columns).push(`${table}.${column}`);
      found.set(key, one);
    }
  }
  return {
    callers: [...found.values()].sort(
      (a, b) => (b.calls ?? -1) - (a.calls ?? -1)
    ),
    more,
    days: callsDays ?? DAYS,
  };
}
