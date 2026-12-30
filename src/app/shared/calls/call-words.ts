import type { Way } from '../access/what-arrives';
import { AccessRow, canCall } from '../access/access-rule';
import type { Caller } from '../access/access.types';
import type { Call, CallFilter, Recorded, Used } from './calls.types';
import { inText } from './when';

/** Equal calls: same caller, path, method and ending. Newest first. */
export interface CallGroup {
  id: string;
  calls: Call[];
  last: Call;
}

/** What would happen to a refused call today. `unknown` where the role of the
 *  key does not decide alone. */
export type Now = 'allowed' | 'refused' | 'stopped' | 'roleOff' | 'unknown';

const RECENT_MS = 7 * 86_400_000;
/** So many tries of one kind are no accident. */
const KEEPS_ASKING = 3;

export const count = (n: number): string => n.toLocaleString('en-US');

/** No key and no person to name, and only some of these calls are noted. */
export const isStranger = (call: Call): boolean =>
  !!call.sampled || (call.appId === null && !call.caller && !call.user);

/**
 * What a page read for itself, signed in as the person who looks at it: rows,
 * lists, the tools of an MCP server. A call with a key alone is a test, and
 * what changes something is worth a line.
 */
export const isLookUp = (call: Call): boolean =>
  call.console &&
  (call.verb === 'GET' || call.resource === 'rpc') &&
  (call.lookup ?? call.userId !== null);

/** Tried or changed on these pages: in the list of tests, and in no other. */
export const isTest = (call: Call): boolean => call.console && !isLookUp(call);

/** What an admin changed here in their own name. */
export const isMade = (call: Call): boolean =>
  isTest(call) &&
  call.userId !== null &&
  call.verb !== 'GET' &&
  call.resource !== 'rpc' &&
  !call.writeCheck &&
  !call.tool;

/** The keys that DreamFactory's own pages come with. */
const OWN_PAGES: Record<string, string> = {
  admin: 'admin interface',
  api_docs: 'API docs',
  file_manager: 'file manager',
};

/** "DreamFactory API docs"; empty for the key of an app. */
export const ownPage = ({
  builtIn,
  caller,
}: Pick<Used, 'builtIn' | 'caller'>): string =>
  builtIn && OWN_PAGES[caller ?? '']
    ? `DreamFactory ${OWN_PAGES[caller ?? '']}`
    : '';

/** `me` is the account of whoever reads it. */
export function callerName(call: Call, me?: number): string {
  const page = ownPage(call);
  if (page) {
    const who = me && call.userId === me ? 'You' : call.user;
    return who ? `${who}, in the ${OWN_PAGES[call.caller ?? '']}` : page;
  }
  // Signed in without a key, the caller is the person.
  if (me && call.userId === me && (call.caller ?? call.user) === call.user) {
    return 'You';
  }
  return (
    call.caller ??
    call.user ??
    call.agent ??
    (call.reason === 'unknown_key' ? 'Unknown key' : 'No key')
  );
}

/** The person who was signed in beside a key; empty where nobody was, or where
 *  the person is the caller. */
export function personBeside(call: Call, me?: number): string {
  if (call.userId === null || !call.user || call.user === call.caller) {
    return '';
  }
  // Those pages are named with the person.
  if (ownPage(call)) return '';
  return me && call.userId === me ? 'You' : call.user;
}

/** "by Data agent", beside a caller that has another name. */
export function byAgent(call: Call): string {
  if (call.byAgent) {
    return call.byAgent === call.caller ? '' : `by ${call.byAgent}`;
  }
  return call.tool ? 'by an AI agent' : '';
}

/** The path as it was sent, without the API where the page names it. */
export function pathOf(call: Call, withApi = true): string {
  const path = call.resource ?? '';
  return withApi ? [call.service, path].filter(Boolean).join('/') : path || '/';
}

export function groupId(call: Call): string {
  return [
    call.appId ?? '',
    call.keyDeleted ? 'deleted' : '',
    call.userId ?? '',
    callerName(call),
    // An app and an agent can have the same key.
    call.byAgent ?? call.tool?.server ?? '',
    call.service,
    call.table ?? call.resource ?? '',
    call.verb,
    call.outcome,
    call.writeCheck ?? '',
    call.reason ?? '',
    call.refusedTable ?? '',
    // One that a covered column kept empty says so on its line.
    call.noRows ? JSON.stringify(call.noRows) : '',
    call.console ? 'test' : '',
  ].join('|');
}

export function groupCalls(calls: Call[]): CallGroup[] {
  const groups = new Map<string, CallGroup>();
  for (const call of calls) {
    const id = groupId(call);
    const group = groups.get(id);
    if (group) group.calls.push(call);
    else groups.set(id, { id, calls: [call], last: call });
  }
  return [...groups.values()];
}

/** Calls this close to each other were made by a program in one go. */
const BURST_GAP_MS = 2000;
const BURST_OF = 3;

/** Every call for itself, but equal ones that came in one go are one line.
 *  Newest first, as the calls. */
export function joinBursts(calls: Call[]): CallGroup[] {
  const lines: CallGroup[] = [];
  const running = new Map<string, CallGroup>();
  for (const call of calls) {
    const kind = groupId(call);
    const line = running.get(kind);
    const newer = line?.calls[line.calls.length - 1];
    if (
      line &&
      newer &&
      // Of strangers only some calls are noted.
      !isStranger(call) &&
      newer.at.getTime() - call.at.getTime() <= BURST_GAP_MS
    ) {
      line.calls.push(call);
      continue;
    }
    const next = { id: `${call.id}`, calls: [call], last: call };
    running.set(kind, next);
    lines.push(next);
  }
  return lines
    .flatMap(line =>
      line.calls.length < BURST_OF
        ? line.calls.map(call => ({
            id: `${call.id}`,
            calls: [call],
            last: call,
          }))
        : [line]
    )
    .sort((a, b) => b.last.id - a.last.id);
}

/** "in 2 seconds", for calls that came in one go. */
export function within(calls: Call[]): string {
  const [first] = calls;
  const ms = first.at.getTime() - calls[calls.length - 1].at.getTime();
  const seconds = Math.max(1, Math.ceil(ms / 1000));
  return `in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}`;
}

const ENDINGS = {
  ok: ['Answered', 'answered'],
  refused: ['Refused', 'refused'],
  limited: ['Over the limit', 'over the limit'],
  failed: ['Failed', 'failed'],
} as const;

const rowsOf = (n: number) => `${count(n)} ${n === 1 ? 'row' : 'rows'}`;

/** "Refused 401", "12 refused", "87 answered, 1,204 rows" */
export function ending({ calls, last }: CallGroup, how = ''): string {
  if (last.writeCheck) {
    return `${calls.length > 1 ? `${count(calls.length)} write checks` : 'Write check'}, ${last.writeCheck}`;
  }
  const [one, many] = ENDINGS[last.outcome];
  const known = calls.filter(call => call.rows !== null);
  const rows =
    last.outcome === 'ok' && known.length === calls.length
      ? `, ${rowsOf(known.reduce((sum, call) => sum + (call.rows ?? 0), 0))}`
      : '';
  // Of strangers only some calls are noted, so a number would be too small.
  return calls.length === 1 || calls.some(isStranger)
    ? `${one} ${last.status}${rows}`
    : `${count(calls.length)} ${many}${how && ` ${how}`}${rows}`;
}

const DID: Record<string, string> = {
  GET: 'Read',
  POST: 'Add to',
  PUT: 'Change',
  PATCH: 'Change',
  DELETE: 'Delete from',
};

/** "Read members"; empty where no records of a table were called for. */
export const actionWords = (call: Call): string =>
  hasRecords(call) ? `${DID[call.verb] ?? call.verb} ${call.table}` : '';

/** Not the list of its columns, which has the name of the table too. */
const hasRecords = ({ table, resource }: Call): boolean =>
  !!table && /^_table\//.test(resource ?? '');

/** How the personal columns of an answer went out, by name. Null where nobody
 *  looked. */
export function personalIn(
  call: Pick<Call, 'maskedFields' | 'realFields' | 'noneFields'>
): Record<Way, string[]> | null {
  const { realFields, maskedFields, noneFields } = call;
  if (!realFields && !maskedFields) return null;
  const nothing = noneFields ?? [];
  return {
    stored: realFields ?? [],
    covered: (maskedFields ?? []).filter(name => !nothing.includes(name)),
    nothing,
  };
}

/** "as stored: ssn, email" or "2 columns covered, 1 not given", as far as it
 *  is known. */
export function personalWords(calls: Call[]): string {
  const of = (way: Way) => [
    ...new Set(
      calls.flatMap(call =>
        call.byTool ? [] : (personalIn(call)?.[way] ?? [])
      )
    ),
  ];
  const real = of('stored');
  if (real.length) {
    const shown = real.slice(0, 3).join(', ');
    return `as stored: ${shown}${real.length > 3 ? ` and ${real.length - 3} more` : ''}`;
  }
  // One that came both ways is said once, by what was seen of it.
  const covered = of('covered');
  const nothing = of('nothing').filter(name => !covered.includes(name));
  const columns = (n: number) => `${n} ${n === 1 ? 'column' : 'columns'}`;
  return [
    ...(covered.length ? [`${columns(covered.length)} covered`] : []),
    ...(nothing.length
      ? [
          `${covered.length ? nothing.length : columns(nothing.length)} not given`,
        ]
      : []),
  ].join(', ');
}

const DOING: Record<string, string> = {
  GET: 'reading',
  POST: 'adding to',
  PUT: 'changing',
  PATCH: 'changing',
  DELETE: 'deleting from',
};

/** "reading loan", "reading borrower, asked for with loan" */
export function doing(call: Call): string {
  const called = doingAlone(call);
  const { refusedTable: table, refusedService: service } = call;
  if (!table) {
    const related = relatedOf(call);
    return related ? `${called} with ${list(related)}` : called;
  }
  const other = !same(service ?? call.service, call.service);
  if (!other && same(table, call.table)) return called;
  const name = other ? `${service}/${table}` : table;
  return call.verb === 'GET'
    ? `reading ${name}, asked for with ${call.table ?? pathOf(call)}`
    : `${called} with the related table ${name}`;
}

function doingAlone(call: Call): string {
  return hasRecords(call)
    ? `${DOING[call.verb] ?? call.verb} ${call.table}`
    : `${call.verb} ${pathOf(call)}`;
}

/** Why it ended like this, in one sentence. */
export function reasonOf(call: Call, now: Now = 'unknown'): string {
  const who = callerName(call);
  switch (call.outcome) {
    case 'ok':
      return '';
    case 'limited':
      return 'A rate limit was used up.';
    case 'failed':
      return call.error || `The answer was ${call.status}.`;
  }
  switch (call.reason) {
    case 'not_allowed':
      return (
        `${call.role ? `The role ${call.role}` : 'The role'} did not cover ` +
        `${doing(call)}.${now === 'allowed' ? ' It does now.' : ''}`
      );
    case 'key_off':
      return `The key ${who} was stopped.`;
    case 'role_off':
      return `${call.role ? `The role ${call.role}` : 'The role of the key'} was off.`;
    case 'no_role':
      return `The key ${who} had no role.`;
    case 'old_key':
      return `This was an old key of ${who}, replaced or deleted before the call.`;
    case 'unknown_key':
      return 'No key here has the value that was sent. Such calls are noted once a minute per address, so there may have been more.';
    case 'no_key':
      return 'The call carried no key. Such calls are noted once a minute per address, so there may have been more.';
    case 'signed_out':
      return 'The session had ended.';
    case 'bad_login':
      return 'The name or password was wrong.';
    case 'needs_person':
      return 'Which rows it gets depends on who is signed in, and nobody was.';
    case 'no_value':
      return 'Which rows it gets depends on a value that is not set for this caller.';
    default:
      return `The answer was ${call.status}. No reason was recorded.`;
  }
}

/** What the status means, where others send another for the same. */
export function codeWords({ outcome, status, reason }: Call): string {
  if (outcome !== 'refused') return '';
  const usual =
    status === 401 && reason === 'not_allowed'
      ? 403
      : status === 400 && ['no_key', 'unknown_key'].includes(reason ?? '')
        ? 401
        : null;
  return usual ? `DreamFactory sends ${status} here, other APIs ${usual}.` : '';
}

/** The same for a line that stands for several calls. */
export function groupReason({ calls, last }: CallGroup, now?: Now): string {
  const reason = reasonOf(last, now);
  return reason && calls.some(call => reasonOf(call, now) !== reason)
    ? `The last one: ${reason}`
    : reason;
}

function part({ query }: Pick<Call, 'query'>, name: string): string | null {
  const found = (query ?? '')
    .split('; ')
    .find(text => text.startsWith(`${name}=`));
  return found ? found.slice(name.length + 1) : null;
}

/** "borrower_by_borrower_id"; null where no related records were asked for. */
export const relatedOf = (call: Call): string | null => part(call, 'related');

const list = (names: string) => names.split(',').join(', ');

/** "claim_id, amount where member_id = ?, limit 50". Empty when nothing was
 *  noted: that can also be a call from before such notes. */
export function askedFor(call: Pick<Call, 'query' | 'verb'>): string {
  const fields = part(call, 'fields');
  const filter = part(call, 'filter');
  const related = part(call, 'related');
  const records = part(call, 'records');
  const order = part(call, 'order');
  const limit = part(call, 'limit');
  const reads = call.verb === 'GET' && call.query !== null;
  const what = part(call, 'count_only')
    ? 'number of records'
    : records
      ? `${records} ${records === '1' ? 'record' : 'records'}`
      : fields && fields !== '*'
        ? list(fields)
        : reads
          ? 'all fields'
          : '';
  return [
    [what, related && `with ${list(related)}`, filter && `where ${filter}`]
      .filter(Boolean)
      .join(' '),
    order && `by ${order}`,
    limit && `limit ${limit}`,
  ]
    .filter(Boolean)
    .join(', ');
}

/**
 * The personal columns a call asked for. Without a list of fields, or with one
 * that was cut, it may have been any of them.
 */
export function personalAsked(call: Call, columns: string[]): string[] {
  const fields = part(call, 'fields');
  // The number of records says nothing of a column.
  if (part(call, 'count_only')) return [];
  if (call.verb !== 'GET' || !fields || /\*|\?|…/.test(fields)) return columns;
  const asked = new Set(
    fields.split(',').map(field => field.trim().toLowerCase())
  );
  return columns.filter(column => asked.has(column.toLowerCase()));
}

/** Whether a call went for personal data. `personal`: table -> columns. */
export function touchesPersonal(
  call: Call,
  personal: Map<string, string[]>
): boolean {
  const columns = (table: string) => personal.get(table) ?? [];
  if (call.table && personalAsked(call, columns(call.table)).length) {
    return true;
  }
  // Related records come along: "members_by_member_id".
  return (part(call, 'related') ?? '')
    .split(',')
    .some(name => columns(name.trim().split('_by_')[0]).length > 0);
}

/* ---- today ---- */

type Rightful = Pick<
  Caller,
  'active' | 'roleId' | 'roleActive' | 'rows' | 'accessKnown'
>;

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

/**
 * The read that the role did not cover: of a related table where one was asked
 * for with it. Null where the server did not say which.
 */
export function turnedDown(call: Call): Call | null {
  if (call.reason !== 'not_allowed') return call;
  const { refusedTable: table } = call;
  const service = call.refusedService ?? call.service;
  if (!table) {
    return relatedOf(call) || !same(service, call.service) ? null : call;
  }
  if (same(service, call.service) && same(table, call.table)) return call;
  return call.verb === 'GET'
    ? {
        ...call,
        service,
        table,
        resource: `_table/${table}`,
        refusedService: null,
        refusedTable: null,
        query: null,
      }
    : null;
}

/** Whether the key's role would let a refused call through now. */
export function nowFor(call: Call, caller: Rightful | undefined): Now {
  if (
    !caller ||
    caller.accessKnown === false ||
    caller.roleId === null ||
    // The role of the person or agent decided, not the one of the key.
    call.userId !== null ||
    call.agent !== null
  ) {
    return 'unknown';
  }
  if (!caller.active) return 'stopped';
  if (!caller.roleActive) return 'roleOff';
  const at = turnedDown(call);
  if (allows(caller.rows, at ?? call)) return at ? 'allowed' : 'unknown';
  return 'refused';
}

function allows(rows: AccessRow[], call: Call): boolean {
  return canCall(rows, call.service, call.verb, call.resource ?? '');
}

/** A choice to leave something refused, for every admin. */
export interface Kept {
  app: number;
  service: string;
  table: string;
  verb: string;
  at: string;
  by: string;
}

export const isKept = (kept: Kept, call: Call): boolean => {
  const { appId, service, table, verb } = turnedDown(call) ?? call;
  return (
    kept.app === appId &&
    kept.service === service &&
    kept.table === table &&
    kept.verb === verb
  );
};

export const refusedByRole = (call: Call): boolean =>
  call.outcome === 'refused' && call.reason === 'not_allowed' && !call.console;

/** A key that was turned down again and again: it keeps asking only while its
 *  last call is not older than a day. */
export const againWords = (last: Date, now: Date): string =>
  now.getTime() - last.getTime() < 86_400_000
    ? `keeps asking, last ${inText(last, now)}`
    : `kept asking until ${inText(last, now)}`;

/**
 * Whether a refusal needs somebody: the key got answers from that table
 * before, or keeps asking for one that exists. Everything else is a rule at
 * work. `exists` is null while nobody knows.
 */
export function needsLook(
  { calls, last }: Pick<CallGroup, 'calls' | 'last'>,
  {
    now,
    kept,
    used,
    exists,
    today,
  }: {
    now: Now;
    kept: boolean;
    used: Used[];
    exists: boolean | null;
    today: Date;
  }
): 'before' | 'again' | null {
  const at = turnedDown(last);
  if (
    !at ||
    !refusedByRole(last) ||
    now !== 'refused' ||
    kept ||
    !at.table ||
    exists === false ||
    today.getTime() - last.at.getTime() > RECENT_MS
  ) {
    return null;
  }
  const there = used.filter(
    u =>
      u.appId === at.appId && u.service === at.service && u.table === at.table
  );
  if (there.some(u => u.ok > 0 && (!u.firstAt || u.firstAt < last.at))) {
    return 'before';
  }
  const tries = Math.max(
    calls.length,
    ...there.filter(u => u.verb === last.verb).map(u => u.refused)
  );
  return tries >= KEEPS_ASKING && exists ? 'again' : null;
}

/** What is known of a key where the server keeps no log of single calls. */
export interface KeyRefusal {
  active: boolean;
  roleActive: boolean;
  refusedAt: Date | null;
  /** Nothing was changed since that would let the key through. */
  open: boolean;
}

/**
 * The same without the calls. A key that was stopped, or whose role is off, is
 * refused by somebody's choice.
 */
export const keyNeedsLook = (
  { active, roleActive, refusedAt, open }: KeyRefusal,
  now: number
): boolean =>
  active &&
  roleActive &&
  open &&
  !!refusedAt &&
  now - refusedAt.getTime() < RECENT_MS;

/* ---- since when ---- */

/** From when on every call is known. Refused ones can be known for a shorter
 *  time than answered ones; the later date holds for both. */
export function recordedSince({ since, refusedSince }: Recorded): Date | null {
  return since && refusedSince && refusedSince > since
    ? refusedSince
    : (since ?? null);
}

/**
 * For an empty list. Never "no calls" without saying since when. `leftOut`:
 * there were some, and the page does not show them.
 */
export function noneSince(
  filter: CallFilter,
  recorded: Recorded,
  now = new Date(),
  leftOut = false
): string {
  if (!recorded.since) {
    return leftOut ? 'No matching calls' : 'No calls recorded yet';
  }
  const known = recordedSince(recorded) as Date;
  const from = filter.since && filter.since > known ? filter.since : known;
  const what =
    filter.outcome?.length === 1
      ? {
          ok: 'answered calls',
          refused: 'refused calls',
          limited: 'calls over the limit',
          failed: 'failed calls',
        }[filter.outcome[0]]
      : 'calls';
  const none = `No ${leftOut ? 'matching ' : ''}${what}${
    filter.slow ? ' of a second or more' : ''
  }`;
  // Before that there may have been some that nobody wrote down.
  if (!filter.until && (!filter.since || known > filter.since)) {
    return `${none}. ${knownSince(filter, recorded, now)}`;
  }
  const until = filter.until ? ` until ${inText(filter.until, now)}` : '';
  return `${none} since ${inText(from, now)}${until}`;
}

/**
 * The one sentence for since when calls, refusals and the columns of an answer
 * are recorded. A part is named only where it began later than the calls, and
 * later than `asked`. Every page that says so takes it from here.
 */
export function recordedWords(
  { since, refusedSince, fieldsSince }: Recorded,
  when: (date: Date) => string = date => inText(date),
  asked?: Date
): string {
  if (!since) return '';
  const start = when(since);
  const later = (date?: Date | null): string | null =>
    date && date > since && (!asked || date > asked) && when(date) !== start
      ? when(date)
      : null;
  const refused = later(refusedSince);
  const columns = later(fieldsSince);
  const parts = [
    !asked || since > asked ? ['calls', start] : [],
    refused ? ['refused calls', refused] : [],
    columns ? ['the columns in the answers', columns] : [],
  ].filter(({ length }) => length);
  if (!parts.length) return '';
  const said = parts
    .map(
      ([what, from], i) => `${what}${i ? '' : ' are recorded'} since ${from}`
    )
    .join(', ');
  return `${said[0].toUpperCase()}${said.slice(1)}.`;
}

/** The same, where recording began later than the time that somebody asked
 *  about. */
export const knownSince = (
  { since }: Pick<CallFilter, 'since'>,
  recorded: Recorded,
  now = new Date()
): string => recordedWords(recorded, date => inText(date, now), since);
