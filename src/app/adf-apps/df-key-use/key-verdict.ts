import { Call, Used } from 'src/app/shared/calls/calls.types';
import { ENDINGS } from 'src/app/shared/calls/call-counts';
import { listed } from 'src/app/shared/news/news.logic';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { AddressReply } from '../df-key-addresses/key-addresses.service';

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Less than this says nothing about what is usual. */
const LEAST_DAYS = 3;
const LEAST_CALLS = 20;
/** So many times an average day is a lot, unless it is still little. */
const TIMES = 3;
const LITTLE = { calls: 50, rows: 100 };

export interface Verdict {
  /** What is not as on the days before; empty when everything is. */
  odd: Array<{ key: string; params: Record<string, string> }>;
  /** What was compared. */
  compared: Array<'addresses' | 'tables' | 'amount' | 'time'>;
}

export interface KeyDays {
  /** Start of what is recorded of this key, in the last 7 days. */
  since: Date;
  /** 24 hours ago. */
  start: Date;
  /** What it did since then, and in the last 24 hours alone. */
  week: Used[];
  today: Used[];
  /** Null where addresses are not kept. */
  addresses: AddressReply | null;
  /** Every call since then; null when these are too many to read. */
  calls: Call[] | null;
  /** The address of whoever looks, when that is one of a private network: many
   *  callers can stand behind it. */
  shared?: string;
}

const sum = (rows: Used[]) => ({
  calls: rows.reduce(
    (n, row) => n + ENDINGS.reduce((all, ending) => all + row[ending], 0),
    0
  ),
  rows: rows.reduce((n, row) => n + (row.rows ?? 0), 0),
});
const text = (n: number) => Math.round(n).toLocaleString('en-US');

/** Too little is recorded to say what is usual: why, for a key that was called
 *  in the last 24 hours. */
export function tooLittle({
  since,
  start,
  week,
  today,
}: Pick<KeyDays, 'since' | 'start' | 'week' | 'today'>): {
  key: 'days' | 'few';
  n: number;
} | null {
  const now = sum(today).calls;
  const before = sum(week).calls - now;
  if (!now) return null;
  if ((start.getTime() - since.getTime()) / DAY < LEAST_DAYS) {
    return { key: 'days', n: 0 };
  }
  return before < LEAST_CALLS ? { key: 'few', n: Math.max(0, before) } : null;
}

/** Whether the calls of the last 24 hours are like those of the days before. Null while
 *  there was none, or too little is recorded to tell. */
export function verdictOf(days: KeyDays): Verdict | null {
  const { since, start, week, today, calls } = days;
  const span = (start.getTime() - since.getTime()) / DAY;
  const [all, now] = [sum(week), sum(today)];
  if (!now.calls || tooLittle(days)) return null;
  const odd: Verdict['odd'] = [];
  const compared: Verdict['compared'] = [];

  const addresses = newAddresses(days);
  if (addresses) {
    compared.push('addresses');
    if (addresses.length) {
      odd.push({ key: 'address', params: { names: listed(addresses) } });
    }
  }

  compared.push('tables');
  for (const [key, reads] of [
    ['read', true],
    ['change', false],
  ] as const) {
    const names = newTables(week, start, reads);
    if (names.length) odd.push({ key, params: { names: listed(names) } });
  }

  compared.push('amount');
  for (const key of ['calls', 'rows'] as const) {
    const average = (all[key] - now[key]) / span;
    if (now[key] >= LITTLE[key] && now[key] > TIMES * average) {
      odd.push({ key, params: { n: text(now[key]), average: text(average) } });
    }
  }

  if (calls) {
    compared.push('time');
    const at = oddHour(calls, start);
    if (at) odd.push({ key: 'time', params: { at } });
  }
  return { odd, compared };
}

/** Null when nobody can tell. */
function newAddresses({ addresses, start, shared }: KeyDays): string[] | null {
  const { resource = [], meta } = addresses ?? {};
  if (!addresses || meta?.truncated || meta?.withoutAddress?.calls) return null;
  const used = resource.flatMap(({ address, firstAt, lastAt }) => {
    const [first, last] = [parseDfDate(firstAt), parseDfDate(lastAt)];
    return address && first && last && last >= start
      ? [{ address, first }]
      : [];
  });
  if (!used.length || used.some(({ address }) => address === shared)) {
    return null;
  }
  return used
    .filter(({ first }) => first >= start)
    .map(({ address }) => address);
}

function newTables(week: Used[], start: Date, reads: boolean): string[] {
  const first = new Map<string, Date | null>();
  for (const row of week) {
    if ((row.verb === 'GET') !== reads || !sum([row]).calls) continue;
    const name = row.table ?? row.service;
    const [at, known] = [row.firstAt ?? null, first.get(name)];
    // One without a date can be from any day.
    if (known === null) continue;
    first.set(name, known && at && known < at ? known : at);
  }
  return [...first].flatMap(([name, at]) => (at && at >= start ? [name] : []));
}

/** "03:12", the first call at a time of day without any on the days before. */
function oddHour(calls: Call[], start: Date): string | null {
  const minute = ({ at }: Call) => at.getHours() * 60 + at.getMinutes();
  const before = calls.filter(({ at }) => at < start).map(minute);
  const near = (a: number, b: number) => {
    const apart = Math.abs(a - b);
    return Math.min(apart, 24 * 60 - apart) * 60_000 <= HOUR;
  };
  const found = calls
    .filter(({ at }) => at >= start)
    .reverse()
    .find(call => !before.some(then => near(then, minute(call))));
  return (
    found?.at.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }) ?? null
  );
}
