import { AccessRow, VERB, canCall } from 'src/app/shared/access/access-rule';
import { Caller } from 'src/app/shared/access/access.types';
import { countBy, countOf, countText } from 'src/app/shared/calls/call-counts';
import { keyNeedsLook, recordedSince } from 'src/app/shared/calls/call-words';
import { Call, LoggedChange, Summary } from 'src/app/shared/calls/calls.types';
import { inText } from 'src/app/shared/calls/when';
import { ownCalls } from 'src/app/shared/live/own-calls';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';

/** Who still calls with a key, without the tests where the log tells them
 *  apart. */
export interface KeyUse {
  /** `calls` is null where only the older statistics know the API. */
  apis: Array<{ service: string; calls: number | null }>;
  /** The numbers start here; empty for the whole 30 days. */
  since: string;
  lastAt: Date | null;
  /** Nothing has called with it, ever. */
  unused: boolean;
}

/** `from`: when the calls asked for begin. */
export function useIn(
  caller: Caller | undefined,
  log: Summary | null,
  from: Date
): KeyUse | undefined {
  const known = log && recordedSince(log);
  if (!log || !known) {
    return (
      caller && {
        apis: (caller.topServices ?? []).map(({ service, requests }) => ({
          service,
          calls: requests,
        })),
        since: '',
        lastAt: caller.lastUsedAt,
        unused: !!caller.usageKnown && !caller.lastUsedAt,
      }
    );
  }
  const counted = [...countBy(log.rows, 'api')].map(([service, { calls }]) => ({
    service,
    calls,
  }));
  const apis = counted.filter(({ calls }) => calls);
  const { lastAt } = countOf(log.rows);
  const older =
    known > from && caller?.lastUsedAt && caller.lastUsedAt < known
      ? caller
      : null;
  return {
    apis: [
      ...apis.sort((a, b) => b.calls - a.calls),
      ...(older?.topServices ?? [])
        .filter(top => !apis.some(({ service }) => service === top.service))
        .map(({ service }) => ({ service, calls: null })),
    ],
    since: known > from ? inText(known) : '',
    lastAt: lastAt ?? older?.lastUsedAt ?? null,
    unused:
      !apis.length &&
      (caller?.createdAt
        ? known <= caller.createdAt
        : !!caller?.usageKnown && !caller.lastUsedAt),
  };
}

/** Who called with a key lately, before another takes its place. */
export interface LastUse {
  lastAt: Date | null;
  /** The address the last call came from. */
  from: string;
  /** Calls in 7 days; empty where they are not counted. */
  calls: string;
  unused: boolean;
}

/** A key that was replaced, beside the one that took its place. */
export interface OldKey {
  id: number;
  works: boolean;
  ended: boolean;
  /** When the new key took its place. */
  replacedAt?: Date | null;
  endsAt: Date | null;
  lastAt: Date | null;
  from: string;
  /** Null while nothing has called with the new key. */
  newAt: Date | null;
}

/** The replacement is saved and logged within moments. */
const SAME_MS = 5000;

export const isSameReplacement = (old: OldKey, at: Date): boolean =>
  !!old.replacedAt && Math.abs(+at - +old.replacedAt) <= SAME_MS;

/** Whether one of these answered calls came with the new key. While the old
 *  one goes on, the log does not tell them apart, but the server notes the
 *  first call with the new one. */
export function newKeyCalled(calls: Date[], old: OldKey | undefined): boolean {
  if (!old || old.newAt) return calls.length > 0;
  const { endsAt } = old;
  return !!endsAt && calls.some(at => at > endsAt);
}

/** What decides how a key is doing. Dates are null when nobody knows. */
export interface KeyFacts {
  active: boolean;
  roleId: number | null;
  roleActive: boolean;
  /** Every install comes with it. */
  builtIn?: boolean;
  /** Its calls are counted somewhere, so that none means none. */
  usageKnown: boolean;
  lastUsedAt: Date | null;
  lastDeniedAt: Date | null;
  /** The key itself was last saved. */
  changedAt: Date | null;
  /** Its role was last saved. */
  roleChangedAt: Date | null;
  /** When a check of this console was last refused. */
  ownRefusalAt: Date | null;
  /** What the log of calls says: whether a refusal needs somebody. Null where
   *  there is no log; then the dates decide. */
  look?: boolean | null;
  /** Only tests from these pages so far. */
  tested?: boolean;
  /** Its calls of 7 days, without tests. Absent where nobody counts them. */
  week?: {
    ok: number;
    refused: number;
    atLeast: boolean;
    /** Every call so far came with a key it had before: the state of the one
     *  that took its place. */
    fresh?: 'tested' | 'waiting';
  };
}

export type KeyWord =
  | 'working'
  | 'waiting'
  | 'tested'
  | 'refused'
  | 'some'
  | 'partly'
  | 'stopped'
  | 'stoppedCalled'
  | 'roleOff'
  | 'noRole'
  | 'builtIn';

export interface KeyState {
  word: KeyWord;
  /** See `.port` in _base.scss. */
  light: 'ok' | 'warn' | 'open' | 'idle';
  /** How many calls were refused, for the word of `some`. */
  refused?: string;
}

const RECENT_MS = 7 * 24 * 60 * 60 * 1000;
/** The check after stopping is recorded as a refusal like any other. */
const OWN_MS = 10_000;

export const isOwnRefusal = (at: Date, own: Date): boolean =>
  Math.abs(at.getTime() - own.getTime()) < OWN_MS;

/** A call was refused lately, and nothing was changed since that would let it
 *  through. The same rule as in the sidebar and the news. */
export function refusalOpen(key: KeyFacts, now: number): boolean {
  const denied = key.lastDeniedAt?.getTime() ?? 0;
  // The keys the console itself uses have no role.
  if (!key.roleId || !denied || now - denied >= RECENT_MS) return false;
  if (key.ownRefusalAt && isOwnRefusal(new Date(denied), key.ownRefusalAt)) {
    return false;
  }
  const changed = key.changedAt?.getTime() ?? 0;
  return key.active
    ? denied > changed && denied > (key.roleChangedAt?.getTime() ?? 0)
    : denied > changed + OWN_MS;
}

/** Somebody called, though none of it was answered so far. */
const calledInVain = ({ lastDeniedAt, ownRefusalAt }: KeyFacts): boolean =>
  !!lastDeniedAt && !(ownRefusalAt && isOwnRefusal(lastDeniedAt, ownRefusalAt));

export function keyState(key: KeyFacts, now: number): KeyState {
  const refused = refusalOpen(key, now);
  const look =
    key.look ??
    keyNeedsLook({ ...key, refusedAt: key.lastDeniedAt, open: refused }, now);
  if (!key.active) {
    return { word: refused ? 'stoppedCalled' : 'stopped', light: 'idle' };
  }
  if (!key.roleId) {
    return { word: key.builtIn ? 'builtIn' : 'noRole', light: 'idle' };
  }
  if (!key.roleActive) return { word: 'roleOff', light: 'idle' };
  const { week } = key;
  if (look) {
    return week && week.refused && week.ok > week.refused
      ? {
          word: 'some',
          light: 'warn',
          refused: countText(week.refused, week.atLeast),
        }
      : { word: 'refused', light: 'open' };
  }
  // Then the refusals were tests as well.
  if (key.tested) return { word: 'tested', light: 'warn' };
  if (week?.fresh) return { word: week.fresh, light: 'warn' };
  // The dates count a refused test like any other call.
  if (refused && (!week || week.refused))
    return { word: 'partly', light: 'ok' };
  return key.usageKnown && !key.lastUsedAt && !calledInVain(key)
    ? { word: 'waiting', light: 'warn' }
    : { word: 'working', light: 'ok' };
}

/** The same for a key as the list of callers has it. */
export const callerState = (
  caller: Caller,
  look: boolean | null,
  now: number,
  tested = false,
  week?: KeyFacts['week']
): KeyState =>
  keyState(
    {
      ...caller,
      usageKnown: !!caller.usageKnown,
      changedAt: caller.changedAt ?? null,
      roleChangedAt: caller.roleChangedAt ?? null,
      ownRefusalAt: ownCalls(caller.keyId, caller.lastDeniedAt).refusedAt,
      look,
      tested,
      week,
    },
    now
  );

/** The tables a role cannot use in one way yet. */
export function tablesWithout(
  rows: AccessRow[],
  api: string,
  tables: string[],
  mask: number
): string[] {
  const verbs = (Object.keys(VERB) as Array<keyof typeof VERB>).filter(
    verb => VERB[verb] & mask
  );
  return tables.filter(table =>
    verbs.some(
      verb =>
        !canCall(rows, api, verb, `_table/${table}`) ||
        // New records are sent to the table, never to one record.
        (verb !== 'POST' && !canCall(rows, api, verb, `_table/${table}/1`))
    )
  );
}

export const isOn = (value: unknown) => [true, 1, '1'].includes(value as never);

/** The last change that gave a key another secret, out of its changes, newest
 *  first. What came before it was made is about an older key with its id. */
export function replacedIn(changes: LoggedChange[]): LoggedChange | null {
  const last = changes.find(
    ({ action, changes }) =>
      action !== 'changed' || changes.some(({ field }) => field === 'api_key')
  );
  return last?.action === 'changed' ? last : null;
}

/** One call of these pages with a key, and how it ended. */
export interface KeyTry {
  status: number;
  at: Date;
}

/** The change that gave a key another secret, and what came after it. */
export interface KeyReplaced {
  change: LoggedChange;
  called: boolean;
  /** The proof that the old key is refused and the new one is let in. */
  tries: { old: KeyTry | null; fresh: KeyTry | null };
}

/** The first try of each key, out of the calls made from these pages since. Of
 *  the new one the first that was answered, if any was. */
export function triesIn(calls: Call[]): KeyReplaced['tries'] {
  const first = (some: Call[]): KeyTry | null => {
    const call = some.reduce<Call | null>(
      (a, b) => (a && a.at <= b.at ? a : b),
      null
    );
    return call && { status: call.status, at: call.at };
  };
  const isOld = ({ reason }: Call) => reason === 'old_key';
  const fresh = calls.filter(call => !isOld(call));
  return {
    old: first(calls.filter(isOld)),
    fresh: first(fresh.filter(call => call.outcome === 'ok')) ?? first(fresh),
  };
}

/** The change that stopped a key, out of its changes, newest first. Null when
 *  the newest one says otherwise: then it is not known. */
export function stopIn(changes: LoggedChange[]): LoggedChange | null {
  for (const change of changes) {
    const active = change.changes.find(({ field }) => field === 'is_active');
    if (!active) continue;
    return change.action === 'changed' && !isOn(active.new) ? change : null;
  }
  return null;
}

/** "Stopped by Noel Hart, yesterday 21:48.", in parts for the translation. */
export function whoStopped(
  { actor, actorId, via }: LoggedChange,
  /** The account of whoever reads it. */
  me?: number
): Pick<TranslatableText, 'key' | 'params'> {
  if (me && actorId === me) return { key: 'you' };
  if (actor) return { key: 'person', params: { name: actor } };
  if (via === 'console') return { key: 'commandLine' };
  return via ? { key: 'key', params: { name: via } } : { key: 'unknown' };
}

const DAY_MS = 86_400_000;

/** "today 14:02", "yesterday 09:12", "tomorrow 08:00", "Dec 3, 18:40" */
export function dayAndTime(
  date: Date,
  now = new Date(),
  locale = 'en'
): TranslatableText {
  const start = (of: Date) => new Date(of).setHours(0, 0, 0, 0);
  const days = Math.round((start(now) - start(date)) / DAY_MS);
  const time = clock(date);
  if (days === 0) return { key: 'apps.when.today', params: { time } };
  if (days === -1) return { key: 'apps.when.tomorrow', params: { time } };
  if (days === 1) return { key: 'apps.when.yesterday', params: { time } };
  const day = date.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
  return { key: 'apps.when.on', params: { day, time } };
}

/** "Dec 26, 2026, 15:10 GMT+1", for a text that is read elsewhere. */
export const exactTime = (date: Date, locale = 'en'): string =>
  date.toLocaleString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  });

export function clock(date: Date, seconds = false): string {
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds && { second: '2-digit' }),
    hourCycle: 'h23',
  });
}
