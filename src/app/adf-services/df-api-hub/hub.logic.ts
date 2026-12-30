import { Caller } from 'src/app/shared/access/access.types';
import type { RealValues } from 'src/app/shared/access/real-values';
import {
  newKeysMasked,
  readersAt,
  stateOfAll,
} from 'src/app/shared/access/values-state';
import { CallCount, countText } from 'src/app/shared/calls/call-counts';
import { keyNeedsLook } from 'src/app/shared/calls/call-words';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';

const text = (
  key: string,
  params?: TranslatableText['params']
): TranslatableText => ({ key: `services.hub.${key}`, params });

/* ---- when ---- */

const DAY_MS = 86_400_000;
const CLOCK = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const DATE = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
});
const DATE_AND_YEAR = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** "today 14:02", "yesterday 09:12", "Dec 3", "Dec 3, 2025" */
export function describeWhen(date: Date, now = new Date()): TranslatableText {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const days = Math.round(
    (midnight - new Date(date).setHours(0, 0, 0, 0)) / DAY_MS
  );
  if (days <= 0) return text('when.today', { time: CLOCK.format(date) });
  if (days === 1) return text('when.yesterday', { time: CLOCK.format(date) });
  const sameYear = date.getFullYear() === now.getFullYear();
  return text('when.on', {
    date: (sameYear ? DATE : DATE_AND_YEAR).format(date),
  });
}

/* ---- rate limits ---- */

export interface LimitRecord {
  id: number;
  type: string;
  rate: number;
  period: string;
  isActive: boolean;
  serviceId: number | null;
  roleId: number | null;
}

const SECONDS: Record<string, number> = {
  minute: 60,
  hour: 3600,
  day: 86400,
  '7-day': 604800,
  '30-day': 2592000,
};
const FOR_ALL = ['instance', 'instance.each_user'];
const FOR_SERVICE = ['instance.service', 'instance.each_user.service'];

/**
 * The limit that a call to this API meets first. Limits on one path or for one
 * user hold only for some calls, so they are not named here.
 */
export function limitOn(
  limits: LimitRecord[],
  serviceId: number,
  roleId?: number | null
): LimitRecord | null {
  const perSecond = (limit: LimitRecord) =>
    limit.rate / (SECONDS[limit.period] ?? 60);
  return (
    limits
      .filter(
        limit =>
          limit.isActive !== false &&
          (FOR_ALL.includes(limit.type) ||
            (FOR_SERVICE.includes(limit.type) &&
              limit.serviceId === serviceId) ||
            (limit.type === 'instance.role' &&
              !!roleId &&
              limit.roleId === roleId))
      )
      .sort((a, b) => perSecond(a) - perSecond(b))[0] ?? null
  );
}

export function describeLimit(limit: LimitRecord): TranslatableText {
  const period = limit.period in SECONDS ? limit.period : 'minute';
  return text(`limit.${period}`, { rate: limit.rate });
}

/* ---- what a key did ---- */

/** ok = calls it, warn = waiting for its first call, open = refused,
 *  idle = stopped or not known. */
export type Light = 'ok' | 'warn' | 'open' | 'idle';

export interface Use {
  light: Light;
  /** Translated one after the other, with a comma between them. */
  texts: TranslatableText[];
}

/** The usage report names only the busiest APIs of a key. */
const TOP_SERVICES = 3;

export interface UseContext {
  /** The API is off or does not answer, so nothing works for any key. */
  down?: boolean;
  /** The calls are listed on the page, each refusal with its own light. */
  listed?: boolean;
  /** Key -> its calls to this API in 7 days, where the server keeps a log.
   *  Then nothing of the older report is said. */
  counts?: Map<number, CallCount> | null;
  atLeast?: boolean;
}

export function describeUse(
  caller: Caller,
  service: string,
  { down, listed, counts, atLeast }: UseContext = {}
): Use {
  const use = counts
    ? useInLog(caller, counts.get(caller.keyId), atLeast)
    : lastUse(caller, service);
  const quiet = down
    ? use.light === 'ok' || use.light === 'warn'
    : listed && use.refused;
  return { light: quiet ? 'idle' : use.light, texts: use.texts };
}

function useInLog(
  caller: Caller,
  count?: CallCount,
  atLeast = false
): Use & { refused?: boolean } {
  if (!caller.active) return { light: 'idle', texts: [text('use.stopped')] };
  if (!caller.roleActive)
    return { light: 'idle', texts: [text('use.roleOff')] };
  if (!count?.calls) {
    if (count?.tested) {
      return {
        light: caller.neverUsed ? 'warn' : 'idle',
        texts: [{ key: 'home.onlyTested' }],
      };
    }
    return caller.neverUsed
      ? { light: 'warn', texts: [text('use.waiting')] }
      : { light: 'idle', texts: [text('use.noneWeek')] };
  }
  return {
    light: count.ok ? 'ok' : 'idle',
    texts: [
      text(count.calls === 1 ? 'use.call' : 'use.calls', {
        count: countText(count.calls, atLeast),
      }),
      ...(count.refused
        ? [
            text('use.ofThemRefused', {
              count: countText(count.refused, atLeast),
            }),
          ]
        : []),
      ...(count.limited
        ? [
            text('use.ofThemLimited', {
              count: countText(count.limited, atLeast),
            }),
          ]
        : []),
      ...(count.failed
        ? [
            text('use.ofThemFailed', {
              count: countText(count.failed, atLeast),
            }),
          ]
        : []),
      ...(count.lastAt ? [describeWhen(count.lastAt)] : []),
    ],
  };
}

function lastUse(caller: Caller, service: string): Use & { refused?: boolean } {
  if (!caller.active) return { light: 'idle', texts: [text('use.stopped')] };
  if (!caller.roleActive)
    return { light: 'idle', texts: [text('use.roleOff')] };
  const { lastDeniedAt, lastUsedAt } = caller;
  if (lastDeniedAt && lastDeniedAt > (lastUsedAt ?? new Date(0))) {
    const look = keyNeedsLook(
      { ...caller, refusedAt: lastDeniedAt, open: true },
      Date.now()
    );
    return {
      light: look ? 'open' : 'idle',
      refused: true,
      texts: [text('use.refused'), describeWhen(lastDeniedAt)],
    };
  }
  if (caller.usageKnown === false) return { light: 'idle', texts: [] };
  const failed =
    caller.lastService === service && (caller.lastStatus ?? 0) >= 500;
  const light = failed ? 'open' : 'ok';
  const ending = failed
    ? [text('use.failed', { status: caller.lastStatus as number })]
    : [];
  const here = caller.topServices.find(top => top.service === service);
  if (here?.requests) {
    return {
      light,
      texts: [
        text(here.requests === 1 ? 'use.call' : 'use.calls', {
          count: here.requests,
        }),
        ...(lastUsedAt && caller.lastService === service
          ? [describeWhen(lastUsedAt)]
          : []),
        ...ending,
      ],
    };
  }
  if (caller.lastService === service && lastUsedAt) {
    return {
      light,
      texts: [text('use.last'), describeWhen(lastUsedAt), ...ending],
    };
  }
  // A key without calls in the report may still have some here.
  const unknown =
    !caller.neverUsed &&
    (caller.calls === null || caller.topServices.length >= TOP_SERVICES);
  return unknown
    ? { light: 'idle', texts: [] }
    : { light: 'warn', texts: [text('use.waiting')] };
}

/* ---- personal data ---- */

export interface ScannedTable {
  name: string;
  columns?: { masked?: number; review?: number };
}

export interface MaskingFacts {
  /** Who gets what of it, as the server says. */
  values: RealValues;
  scannedAt: string | null;
  scanError: string | null;
  tables: ScannedTable[];
  /** Columns that wait for a person, where all of them were read. */
  review?: number;
  /** Every undecided one, those too in which nothing looks personal. */
  undecided?: number;
}

export interface PersonalData {
  state:
    | 'notScanned'
    | 'failed'
    | 'none'
    | 'empty'
    | 'masked'
    | 'undecided'
    | 'unread'
    | 'open';
  /** Those that readers get as they are stored. */
  columns: number;
  /** Those that a scan or a person is sure of. */
  said: number;
  /** Those that wait for a person. */
  review: number;
}

export function personalData(
  { values, scannedAt, scanError, tables, ...counted }: MaskingFacts,
  service: string
): PersonalData {
  const sum = (of: 'masked' | 'review') =>
    tables.reduce((all, t) => all + (t.columns?.[of] ?? 0), 0);
  const said = sum('masked');
  const review = counted.review ?? sum('review');
  const found = { said, review };
  if (!scannedAt) {
    const state = scanError ? 'failed' : 'notScanned';
    return { ...found, state, columns: 0 };
  }
  if (!said && !review) {
    // An earlier scan says nothing about a database that no longer answers.
    const state = scanError ? 'failed' : tables.length ? 'none' : 'empty';
    return { ...found, state, columns: 0 };
  }
  const { all: readers, real, columns } = readersAt(values, service);
  if (real.length) return { ...found, state: 'open', columns };
  // They get what waits for a decision as it is stored.
  if (stateOfAll(values, service).state === 'check') {
    return { ...found, state: 'undecided', columns: 0 };
  }
  const masked = readers.length || newKeysMasked(values, service);
  const state = masked ? 'masked' : 'unread';
  return { ...found, state, columns: 0 };
}
