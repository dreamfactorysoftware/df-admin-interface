import { Params } from '@angular/router';
import { Counted, countOf, countText, withTests } from './call-counts';
import { activityParams } from './activity-params';
import type { Call, CallFilter, Outcome, Page } from './calls.types';
import { daysAgo } from './df-call-counts.service';
import { inText } from './when';

/** What there is instead of an empty list, and where. */
export interface Nearest {
  id: 'earlier' | 'others' | 'tests';
  text: string;
  params: Params;
}

const DAY_MS = 86_400_000;
/** The periods that Activity offers. */
const PERIODS = [1, 7, 30, 90];

const ENDED: Record<Outcome, string> = {
  ok: 'answered call',
  refused: 'refused call',
  limited: 'call over the limit',
  failed: 'failed call',
};

/** The shortest period that holds a moment; null when none does. */
export function periodWith(at: Date, now = new Date()): number | null {
  const age = now.getTime() - at.getTime();
  return PERIODS.find(days => age < days * DAY_MS) ?? null;
}

/** "Last refused call yesterday 23:09, 15 in 7 days" */
export function earlier(
  filter: CallFilter,
  last: Call,
  counted: Counted | null,
  now = new Date()
): Nearest | null {
  const days = periodWith(last.at, now);
  if (days === null) return null;
  const { outcome, console: tests } = filter;
  const kind =
    tests && !filter.lookup
      ? 'test'
      : outcome?.length === 1
        ? ENDED[outcome[0]]
        : 'call';
  const count = counted && numberOf(filter, counted);
  const params = activityParams({
    ...filter,
    since: daysAgo(days, now.getTime()),
    until: undefined,
  });
  return {
    id: 'earlier',
    text: `Last ${kind} ${inText(last.at, now)}${
      count ? `, ${count} in ${days === 1 ? '24 hours' : `${days} days`}` : ''
    }`,
    params,
  };
}

/** How many calls a list with this filter holds. */
function numberOf(filter: CallFilter, counted: Counted): string | null {
  // What the list holds and could not be counted leaves no number.
  if (filter.console !== false && !counted.tests) return null;
  const rows =
    filter.console === false ? counted.rows : withTests(counted.rows);
  const sums = countOf(filter.console ? rows.filter(({ test }) => test) : rows);
  const n = filter.outcome
    ? filter.outcome.reduce((sum, outcome) => sum + sums[outcome], 0)
    : sums.calls;
  return n
    ? countText(
        n,
        counted.atLeast ||
          (filter.console !== false && counted.tests === 'atLeast')
      )
    : null;
}

/** "12 other calls", which did not end the way that was asked for. */
export function others(filter: CallFilter, counted: Counted): Nearest | null {
  const all = { ...filter, outcome: undefined };
  const n = numberOf(all, counted);
  return n
    ? {
        id: 'others',
        text: `${n} ${n === '1' ? 'call' : 'calls'} that ended another way`,
        params: activityParams(all),
      }
    : null;
}

/** "10 tests" */
export function tested(filter: CallFilter, page: Page<Call>): Nearest | null {
  const n = page.rows.length;
  return n
    ? {
        id: 'tests',
        text: `${countText(n, page.before !== null)} ${n === 1 ? 'test' : 'tests'}`,
        params: activityParams({ ...filter, console: true, lookup: false }),
      }
    : null;
}
