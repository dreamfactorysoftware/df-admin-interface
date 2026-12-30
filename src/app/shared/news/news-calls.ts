import { AccessRow, VERB, canCall } from '../access/access-rule';
import { NO_TESTS } from '../calls/activity-params';
import { doing, pathOf, turnedDown } from '../calls/call-words';
import { Call, LoggedChange, Page, Used } from '../calls/calls.types';
import { inText } from '../calls/when';
import { friendlyMessage } from '../utilities/app-error';
import { listed } from './news.logic';
import { NewsItem } from './news.types';

/** Calls that did not get an answer, put together where one line says it. */
export interface Trouble {
  id: string;
  kind: 'refused' | 'failed' | 'limited' | 'stopped' | 'unknown';
  appId: number | null;
  /** Today's name of the key, or the one it had. */
  name: string;
  service: string;
  table: string | null;
  /** Newest first. */
  calls: Call[];
  count: number;
  /** There were more than could be read. */
  atLeast: boolean;
  /** By a deleted key whose number a newer one has since this moment. */
  until?: Date;
  /** Two keys had this number in the period. */
  twice?: boolean;
}

/** What was looked up about one of them. Null: could not be found out. */
export interface Proof {
  /** The newest call of that kind that got an answer. */
  answered?: Call | null;
  tables?: string[] | null;
  /** The refusal needs somebody, by the rule of the list of calls. */
  look?: boolean;
  cause?: Cause | null;
  /** When the key was deleted, as far as that was recorded. */
  deletedAt?: Date | null;
  /** What a stopped key was refused for that reason, in the whole period. */
  off?: Page<Call> | null;
}

/** The period of every number: the one the table of APIs counts. */
export interface Period {
  start: Date;
  /** "in 7 days" */
  words: string;
  /** What was used in it; null when that could not be read. */
  used: Used[] | null;
  atLeast: boolean;
  /** The calls of a trouble itself are known from here on. */
  read: Date;
}

export interface Cause {
  /** Null for a change without an author. */
  who: string | null;
  /** "the role Underwriting", "the key Lending portal" */
  what: string;
  at: Date;
}

export interface KeyNow {
  name: string;
  active: boolean;
  builtIn: boolean;
  createdAt?: Date | null;
}

const OFF = ['key_off', 'old_key'];
const NOT_ALLOWED = ['not_allowed', 'role_off', 'no_role', 'other'];
const MINUTE = 60_000;
const WEEK = 'in 7 days';

function kindOf(call: Call): Trouble['kind'] | null {
  if (call.outcome === 'failed') return 'failed';
  if (call.outcome === 'limited') return 'limited';
  if (call.outcome !== 'refused' || !call.reason) return null;
  if (OFF.includes(call.reason)) return 'stopped';
  if (call.reason === 'unknown_key') return 'unknown';
  // Sessions that ended and calls without any key are everyday noise.
  return NOT_ALLOWED.includes(call.reason) ? 'refused' : null;
}

/** `calls` newest first; `complete` when none is missing. */
export function troubles(
  calls: Call[],
  complete: boolean,
  keys: ReadonlyMap<number, KeyNow>,
  /** Who looks at this; what they did themselves is no news to them. */
  me?: number
): Trouble[] {
  const found = new Map<string, Trouble>();
  for (const call of calls) {
    const own = call.appId === null && !!call.userId && call.userId === me;
    const kind = call.console || own ? null : kindOf(call);
    const holder = call.appId === null ? undefined : keys.get(call.appId);
    if (!kind || holder?.builtIn) continue;
    const until =
      holder?.createdAt && call.at < holder.createdAt
        ? holder.createdAt
        : undefined;
    const key = until ? undefined : holder;
    const name = key?.name ?? call.caller ?? call.user ?? call.agent;
    if (!name && kind !== 'unknown') continue;
    const read = call.verb === 'GET' ? 'read' : 'change';
    const id = [
      kind,
      kind === 'unknown' ? '' : (call.appId ?? name),
      ...(kind === 'stopped' ? [call.reason] : [call.service]),
      ...(kind === 'failed' ? [call.table, read] : []),
      // What the line says of it, so that no two lines say the same.
      ...(kind === 'refused' && call.table ? [doing(call)] : []),
      ...(until ? ['before'] : []),
    ].join('|');
    const known = found.get(id);
    if (known) {
      known.calls.push(call);
      known.count++;
      continue;
    }
    found.set(id, {
      id,
      kind,
      appId: call.appId,
      name: name ?? '',
      service: call.service,
      table: call.table,
      calls: [call],
      count: 1,
      atLeast: !complete,
      ...(until && { until }),
    });
  }
  const all = [...found.values()];
  const reused = all.filter(t => t.until).map(t => t.appId);
  return all.map(t => (reused.includes(t.appId) ? { ...t, twice: true } : t));
}

export interface Unseen {
  used: Used;
  outcome: 'refused' | 'failed' | 'limited';
}

const isRead = ({ verb }: { verb: string }) => verb === 'GET';

/**
 * What the sums know of and the calls that were read do not show, newest
 * first: one busy caller can fill the newest calls alone.
 */
export function unseen(used: Used[], calls: Call[]): Unseen[] {
  const last = ({ used: u, outcome }: Unseen) =>
    ((outcome === 'refused' && u.lastRefusedAt) || u.lastAt)?.getTime() ?? 0;
  const noise = ({ lastReason }: Used) =>
    !!lastReason && ![...OFF, ...NOT_ALLOWED].includes(lastReason);
  return used
    .flatMap(u =>
      (['refused', 'failed', 'limited'] as const)
        .filter(
          outcome =>
            u.appId !== null &&
            u[outcome] > 0 &&
            !(outcome === 'refused' && noise(u)) &&
            !calls.some(
              c =>
                c.outcome === outcome &&
                c.appId === u.appId &&
                c.service === u.service &&
                c.table === u.table &&
                isRead(c) === isRead(u)
            )
        )
        .map(outcome => ({ used: u, outcome }))
    )
    .sort((a, b) => last(b) - last(a));
}

/** When this run of refusals began: the first one after the last answer. */
export function startedAt(t: Trouble, answered?: Call | null): Date {
  const since = t.calls.filter(c => !answered || c.id > answered.id);
  return (since[since.length - 1] ?? t.calls[t.calls.length - 1]).at;
}

/** A list that names no table with that name; case is the database's matter. */
export const isMissing = (table: string, tables: string[]) =>
  !tables.some(t => t.toLowerCase() === table.toLowerCase());

/** What the link filters by, so that a number opens what it counts. */
interface Opens {
  tests: number;
  outcome: 'refused' | 'failed' | 'limited';
  key?: number;
  person?: number;
  api?: string;
  table?: string;
  method?: string;
}

function countUsed(used: Used[], by: Opens): number {
  return used
    .filter(
      row =>
        (by.key === undefined
          ? row.appId === null && row.userId === by.person
          : row.appId === by.key) &&
        (!by.api || row.service === by.api) &&
        (!by.table || row.table === by.table) &&
        (!by.method || row.verb === by.method)
    )
    .reduce((n, row) => n + row[by.outcome], 0);
}

/** The agent that made all of these calls, where the key has another name. */
function agentOf({ calls, name }: Trouble): string {
  const agents = new Set(calls.map(({ byAgent }) => byAgent || ''));
  const [agent] = agents;
  return agents.size === 1 && agent !== name ? agent : '';
}

function callerOf(trouble: Trouble): string {
  const agent = agentOf(trouble);
  return agent ? `${agent}, with the key ${trouble.name},` : trouble.name;
}

const inUrl = (at: Date) => `${at.toISOString().slice(0, 19)}Z`;

export function troubleNews(
  t: Trouble,
  proof: Proof,
  label: string,
  key: KeyNow | undefined,
  period: Period,
  /** The key was deleted: nobody can do anything for it any more. */
  gone = false
): NewsItem {
  const [last] = t.calls;
  const { answered, cause, off } = proof;
  const sameVerb = t.calls.every(({ verb }) => verb === last.verb);
  const onTable = !!t.table && ['refused', 'failed'].includes(t.kind);
  const opens: Opens = {
    // Tests are not among the calls that are counted here.
    tests: NO_TESTS,
    ...(t.appId !== null
      ? { key: t.appId }
      : last.userId && { person: last.userId }),
    ...(t.kind !== 'stopped' && { api: t.service }),
    ...(onTable && t.table && { table: t.table }),
    // What was refused is counted in calls everywhere, however each of them
    // was sent; errors are told apart.
    ...(onTable && sameVerb && t.kind === 'failed' && { method: last.verb }),
    outcome: t.kind === 'failed' || t.kind === 'limited' ? t.kind : 'refused',
  };

  let { count, atLeast } = t;
  /** Of the refused calls, where not all of them are. */
  let reads = 0;
  let { start, words } = { start: period.read, words: '' };
  // Calls from before belong to an earlier stop or to a wrong key.
  const stop =
    t.kind === 'stopped' &&
    last.reason === 'key_off' &&
    key?.active === false &&
    cause &&
    cause.at >= period.start
      ? cause.at
      : null;
  if (t.kind === 'stopped') {
    if (off) {
      const own = off.rows.filter(
        ({ reason, at }) => reason === last.reason && (!stop || at >= stop)
      );
      count = Math.max(1, own.length);
      atLeast = off.before !== null;
      start = stop ?? period.start;
      words = stop ? 'since' : period.words;
    }
  } else if (
    // The sums do not tell apart whose number it was.
    !t.twice &&
    period.used &&
    (opens.key ?? opens.person) !== undefined
  ) {
    const sum = countUsed(period.used, opens);
    // The newest call may not be in the sum yet.
    if (sum >= t.count) {
      count = sum;
      atLeast = period.atLeast;
      ({ start, words } = period);
      if (t.kind === 'refused' && onTable) {
        const some = countUsed(period.used, { ...opens, method: 'GET' });
        reads = some < count ? some : 0;
      }
    }
  }
  words ||= `since ${inText(period.read)}`;
  const n = `${atLeast ? 'at least ' : ''}${count.toLocaleString('en-US')}`;
  const N = n[0].toUpperCase() + n.slice(1);
  const calls = count === 1 ? 'call' : 'calls';

  const base = {
    id: t.id,
    at: last.at,
    link: '/activity',
    query: {
      ...opens,
      // The list shows 7 days unless a link asks for something else.
      ...(words !== WEEK && { since: inUrl(start) }),
      ...(t.until && { until: inUrl(t.until) }),
    },
    action: 'See calls',
  };
  const over = !!answered && answered.id > last.id;
  const said = (...parts: Array<string | false | null | undefined>) =>
    parts.filter(Boolean).join(' ');
  // The key alone does not say that an agent called with it.
  const agent = agentOf(t);
  const caller = callerOf(t);
  // The numbers are those of the key, whoever used it.
  const mine = agent ? ' with this key' : '';
  const why =
    cause &&
    `${
      cause.who
        ? `${cause.who} changed ${cause.what}`
        : `${cause.what[0].toUpperCase()}${cause.what.slice(1)} was changed`
    } ${clockOf(cause.at)}; before that it was allowed.`;

  switch (t.kind) {
    case 'stopped': {
      const name = gone
        ? `${t.name} was deleted${
            proof.deletedAt && last.at > proof.deletedAt
              ? ' and is still being used'
              : ''
          }.`
        : last.reason === 'old_key'
          ? `The old key of ${t.name} is still being used.`
          : !key
            ? `${t.name} was stopped.`
            : key.active
              ? `${t.name} runs again.`
              : `${t.name} is stopped.`;
      return {
        ...base,
        kind: 'stopped',
        tone: 'plain',
        text: `${name} ${N} ${calls} refused ${words}`,
        ...(cause &&
          last.reason === 'key_off' &&
          key &&
          !key.active && {
            detail: `Stopped ${cause.who ? `by ${cause.who === 'You' ? 'you' : cause.who} ` : ''}${clockOf(cause.at)}`,
          }),
      };
    }
    case 'unknown': {
      const from = [
        ...new Set(
          t.calls.map(c => c.clientIp).filter((ip): ip is string => !!ip)
        ),
      ];
      // The server writes these down once a minute at most, so no number.
      return {
        ...base,
        kind: 'refused',
        tone: 'plain',
        text: `An unknown key was refused on ${label}`,
        ...(from.length && { detail: `From ${listed(from)}` }),
      };
    }
    case 'limited':
      return {
        ...base,
        kind: 'refused',
        tone: 'plain',
        text: `${caller} reached its rate limit on ${label}`,
        detail: `${N} ${calls}${mine} held back ${words}.`,
      };
    case 'failed': {
      const broken = last.status >= 500 && !over && !gone;
      const plain = last.error ? friendlyMessage(last.error, last.verb) : '';
      const reason = plain.startsWith('errors.') ? plain : undefined;
      return {
        ...base,
        kind: 'failed',
        tone: broken ? 'needs' : 'plain',
        text: `${caller} got errors ${
          last.verb === 'GET' ? 'from' : 'writing to'
        } ${t.table ?? label}`,
        detail: said(
          `${N} ${count === 1 ? 'error' : 'errors'}${mine} ${words}${
            t.table ? `, ${label}` : ''
          }.`,
          `The last answer was ${last.status}.`,
          !reason && last.error,
          over && 'A later call was answered.'
        ),
        ...(reason && { reason }),
      };
    }
    default: {
      const table = turnedDown(last)?.table;
      const missing =
        !!table && !!proof.tables && isMissing(table, proof.tables);
      return {
        ...base,
        kind: 'refused',
        tone: !over && !gone && proof.look ? 'needs' : 'plain',
        text: t.table
          ? `${caller} was refused ${doing(last)}`
          : `${caller} was refused on ${label}`,
        detail: said(
          // Not one filter fits these paths, so they are named, not counted.
          t.table
            ? // The same number as in the rules and in the list of calls.
              `${N} ${calls}${mine} refused ${words}, ${label}${
                reads
                  ? `, ${reads.toLocaleString('en-US')} of them ${
                      reads === 1 ? 'a read' : 'reads'
                    }`
                  : ''
              }.`
            : `${listed([...new Set(t.calls.map(c => `${c.verb} ${pathOf(c)}`))])}.`,
          missing && `There is no table ${table}.`,
          last.reason === 'role_off' &&
            `Its role${last.role ? ` ${last.role}` : ''} is switched off.`,
          last.reason === 'no_role' && 'It has no role.',
          last.reason === 'not_allowed' &&
            last.role &&
            !why &&
            !missing &&
            !over &&
            `Its role ${last.role} does not allow it.`,
          why,
          over && 'A later call was answered.'
        ),
      };
    }
  }
}

const isWrite = ({ verb }: Call) => verb !== 'GET';

/**
 * What one key was refused on one API is one line that names every kind of it,
 * with what would have changed something first. Its link opens all of them.
 */
export function joinRefusals(
  found: Array<{ trouble: Trouble; item: NewsItem }>,
  period: Period
): NewsItem[] {
  const groups = new Map<string, typeof found>();
  for (const one of found) {
    const { kind, id, appId, service, until } = one.trouble;
    const key =
      kind === 'refused' && appId !== null
        ? ['refused', appId, service, until ? 'before' : ''].join('|')
        : id;
    groups.set(key, [...(groups.get(key) ?? []), one]);
  }
  return [...groups.values()].map(group => {
    if (group.length === 1) return group[0].item;
    const rank = ({ trouble, item }: (typeof group)[number]) =>
      Number(!trouble.calls.some(isWrite)) * 2 + Number(item.tone !== 'needs');
    const [lead, ...rest] = [...group].sort((a, b) => rank(a) - rank(b));
    const { trouble } = lead;
    // Not all of it was the agent: then the key is all they have in common.
    const agents = new Set(group.map(one => agentOf(one.trouble)));
    const item =
      agents.size > 1
        ? {
            ...lead.item,
            text: lead.item.text.replace(callerOf(trouble), trouble.name),
          }
        : lead.item;
    const opens: Opens = {
      tests: NO_TESTS,
      key: trouble.appId as number,
      api: trouble.service,
      outcome: 'refused',
    };
    const sum =
      period.used && !trouble.twice ? countUsed(period.used, opens) : 0;
    const read = group.reduce((n, { trouble: t }) => n + t.count, 0);
    const whole = sum >= read;
    const n = whole ? sum : read;
    const atLeast = whole
      ? period.atLeast
      : group.some(({ trouble: t }) => t.atLeast);
    const start = whole ? period.start : period.read;
    const words = whole ? period.words : `since ${inText(period.read)}`;
    const { table } = trouble;
    const there =
      whole && table ? countUsed(period.used ?? [], { ...opens, table }) : 0;
    const ofThem =
      there && there < n
        ? `, ${there.toLocaleString('en-US')} of them on ${table}`
        : '';
    const kinds = [
      ...new Set(rest.flatMap(({ trouble: t }) => t.calls.map(doing))),
    ].filter(kind => !trouble.calls.some(call => doing(call) === kind));
    return {
      ...item,
      id: `refused|${trouble.appId}|${trouble.service}`,
      tone: group.some(one => one.item.tone === 'needs') ? 'needs' : 'plain',
      at: group.reduce(
        (last, one) =>
          one.item.at && (!last || one.item.at > last) ? one.item.at : last,
        item.at
      ),
      query: {
        ...opens,
        ...(words !== WEEK && { since: inUrl(start) }),
        ...(trouble.until && { until: inUrl(trouble.until) }),
      },
      detail: [
        kinds.length && `Also ${listed(kinds, 4)}.`,
        `${atLeast ? 'At least ' : ''}${n.toLocaleString('en-US')} calls refused ${words} in all${ofThem}.`,
      ]
        .filter(Boolean)
        .join(' '),
    } satisfies NewsItem;
  });
}

/** Seven days as in the table of APIs, longer after a longer absence. */
export function periodOf(
  start: Date,
  week: Date
): Pick<Period, 'start' | 'words'> {
  // A first look asks for the same week, a moment earlier.
  return week.getTime() - start.getTime() < MINUTE
    ? { start: week, words: WEEK }
    : { start, words: `since ${inText(start)}` };
}

function clockOf(at: Date): string {
  const time = at.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  return at.toDateString() === new Date().toDateString()
    ? `today ${time}`
    : `on ${at.toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}, ${time}`;
}

// ─── Causes ─────────────────────────────────────────────────────────────

/** What keys and roles allow, as it stands now. */
export interface Rights {
  /** Key -> its role. */
  roleOf: ReadonlyMap<number, number | null>;
  roles: ReadonlyMap<number, { active: boolean; rows: AccessRow[] }>;
}

interface Before {
  role: number | null;
  active: boolean;
  rows: AccessRow[];
}

/** As the change log writes one access row. */
interface LoggedRow {
  service?: string | null;
  serviceId?: number | null;
  component?: string | null;
  verbMask: number;
  requestorMask: number;
}

const isRow = (value: unknown): value is LoggedRow =>
  !!value && typeof value === 'object' && 'verbMask' in value;

const toRow = (row: LoggedRow): AccessRow => ({
  service: row.service ?? (row.serviceId ? `#${row.serviceId}` : null),
  component: row.component ?? null,
  verbMask: row.verbMask,
  requestorMask: row.requestorMask,
});

const same = (a: AccessRow, b: AccessRow) =>
  a.service === b.service &&
  (a.component ?? '') === (b.component ?? '') &&
  a.verbMask === b.verbMask &&
  a.requestorMask === b.requestorMask;

/** The access rows before a change, or null when it does not add up. */
function undoRows(rows: AccessRow[], change: LoggedChange): AccessRow[] | null {
  const before = [...rows];
  for (const field of change.changes) {
    if (field.field !== 'access') continue;
    if (field.new != null) {
      if (!isRow(field.new)) return null;
      const added = toRow(field.new);
      const at = before.findIndex(row => same(row, added));
      if (at < 0) return null;
      before.splice(at, 1);
    }
    if (field.old != null) {
      if (!isRow(field.old)) return null;
      before.push(toRow(field.old));
    }
  }
  return before;
}

/** What a key was allowed before every change from `id` on was made. */
function rightsBefore(
  id: number,
  keyId: number,
  now: Rights,
  changes: LoggedChange[]
): Before | null {
  const later = changes.filter(c => c.id >= id).sort((a, b) => b.id - a.id);
  const field = (c: LoggedChange, name: string) =>
    c.changes.find(f => f.field === name);
  let role = now.roleOf.get(keyId);
  if (role === undefined) return null;
  for (const c of later) {
    const moved =
      c.type === 'key' && Number(c.recordId) === keyId && field(c, 'role_id');
    if (moved) role = moved.old == null ? null : Number(moved.old);
  }
  if (role === null) return { role, active: false, rows: [] };
  const known = now.roles.get(role);
  if (!known) return null;
  let rows: AccessRow[] | null = known.rows;
  let active = known.active;
  for (const c of later) {
    if (c.type !== 'role' || Number(c.recordId) !== role) continue;
    // One that was made again under the same number is not the same role.
    if (c.action !== 'changed') return null;
    rows = undoRows(rows, c);
    if (!rows) return null;
    const flag = field(c, 'is_active');
    if (flag) active = !!flag.old;
  }
  return { role, active, rows };
}

/**
 * The change that took a call away: the same call was allowed right before it
 * and refused right after. Null when no change does that, or when the log does
 * not reach back far enough.
 */
export function causeOf(
  call: Call,
  from: Date,
  to: Date,
  now: Rights,
  changes: LoggedChange[],
  person: (change: LoggedChange) => string | null
): Cause | null {
  if (call.appId === null || !(call.verb in VERB)) return null;
  const keyId = call.appId;
  const allowed = (id: number): boolean | null => {
    const rights = rightsBefore(id, keyId, now, changes);
    return (
      rights &&
      rights.active &&
      canCall(rights.rows, call.service, call.verb, call.resource ?? '')
    );
  };
  for (const change of changes) {
    // The log and the calls are written with a second's precision.
    if (change.at.getTime() < from.getTime() || change.at > to) continue;
    if (allowed(change.id) === true && allowed(change.id + 1) === false) {
      return {
        who: person(change),
        what: `the ${change.type} ${change.name}`,
        at: change.at,
      };
    }
  }
  return null;
}

/** The last time this key was stopped, where that is known. */
export function stopOf(
  keyId: number,
  changes: LoggedChange[],
  person: (change: LoggedChange) => string | null
): Cause | null {
  const stop = changes.find(
    c =>
      c.type === 'key' &&
      Number(c.recordId) === keyId &&
      c.changes.some(f => f.field === 'is_active' && !f.new)
  );
  return stop
    ? { who: person(stop), what: `the key ${stop.name}`, at: stop.at }
    : null;
}
