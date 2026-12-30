import { Params } from '@angular/router';
import { parseDfDate } from '../utilities/access-usage';
import type { CallFilter, Outcome, PersonalIn } from './calls.types';

/** The value of `tests` in the address of Activity that leaves them out. For
 *  every link on a number of real calls. */
export const NO_TESTS = 0;

/** The same filter as the address of Activity. */
export function activityParams(asked: CallFilter): Params {
  const { since } = asked;
  const past = since ? (Date.now() - since.getTime()) / 86_400_000 : 90;
  // An hour or two of an open page do not make a week longer.
  // With an end it is a fixed time, which must not move on.
  const days = asked.until
    ? undefined
    : [1, 7, 30, 90].find(d => Math.abs(past - d) <= 0.1);
  return {
    key: asked.appId,
    person: asked.userId,
    role: asked.roleId,
    api: asked.service,
    table: asked.table,
    method: asked.verb,
    outcome: asked.outcome?.join(),
    agents: asked.agents ? 1 : undefined,
    // Tests are in the list unless they were left out here.
    tests: asked.lookup
      ? undefined
      : asked.console === undefined
        ? undefined
        : asked.console
          ? 1
          : NO_TESTS,
    pages: asked.lookup ? 1 : undefined,
    number: asked.traceId,
    address: asked.clientIp,
    personal: asked.personal,
    column: asked.column,
    slow: asked.slow ? 1 : undefined,
    admins: asked.admins === undefined ? undefined : Number(asked.admins),
    // Seven are the ones that Activity begins with.
    days: days === 7 ? null : days,
    // Else exactly from where the calls here begin.
    since: days ? undefined : since?.toISOString(),
    until: asked.until?.toISOString(),
  };
}

/** The filter that the server sends beside a number: its calls and no other. */
export interface CountedBy {
  appId?: number;
  userId?: number;
  service?: string;
  table?: string;
  column?: string;
  personal?: PersonalIn;
  outcome?: string;
  admins?: boolean;
  console?: boolean;
  since?: string;
  until?: string;
}

/** The calls behind a number of the server, as a filter of the list. */
export function filterOf(counted: CountedBy): CallFilter {
  const { outcome, since, until, ...same } = counted;
  return {
    ...same,
    outcome: outcome ? (outcome.split(',') as Outcome[]) : undefined,
    since: parseDfDate(since) ?? undefined,
    until: parseDfDate(until) ?? undefined,
  };
}

/** The same as the address of Activity. */
export const countedParams = (counted: CountedBy): Params =>
  activityParams(filterOf(counted));
