import { tierOf } from 'src/app/adf-data-masking/data-masking.catalog';
import { inText } from '../calls/when';
import { parseDfDate } from '../utilities/access-usage';
import { ColumnRef, columnId, inRow } from '../access/real-values';
import type {
  Counted,
  Rehearsal,
  RehearsedCaller,
  RehearsedColumn,
  Unchanged,
} from './rehearsal.types';

/** A key below `rehearsal`, with what goes into the sentence. */
export interface Said {
  key: string;
  params?: Record<string, unknown>;
}

/** Stops: refused. Other: answered with other values. */
export type State = 'stops' | 'other' | 'unknown' | 'same' | 'unused';

/** One program that calls the API, and how it goes on. */
export interface Program {
  id: string;
  name: string;
  state: State;
  /** Follows its name: "goes on as today". */
  verdict: Said;
  notes: Said[];
  caller: RehearsedCaller;
  /** Another program that gets the same values, shown above. */
  like: string | null;
}

export const LIGHT: Record<State, 'bad' | 'warn' | 'ok' | 'idle'> = {
  stops: 'bad',
  other: 'warn',
  unknown: 'idle',
  same: 'ok',
  unused: 'idle',
};

export const callerId = ({ kind, id }: { kind: string; id: string }): string =>
  `${kind}|${id}`;

const number = (n: number) => n.toLocaleString('en-US');
const one = (key: string, n: number) => (n === 1 ? `${key}One` : key);
const REFUSED = ['key_stopped', 'not_allowed', 'over_limit'];

/** "service_date, denial_code", each name once. */
const OR = new Intl.ListFormat('en-US', { type: 'disjunction' });
const AND = new Intl.ListFormat('en-US', { type: 'conjunction' });
const namesOf = (columns: ColumnRef[], list = OR): string =>
  list.format([...new Set(columns.map(({ column }) => column))]);

export const becomesMasked = ({ now, then }: RehearsedColumn): boolean =>
  now.values === 'real' && then.values === 'masked';

/** Whether anybody notices the change, as far as the record goes. */
export const concernsSomebody = ({ callers }: Rehearsal): boolean =>
  callers.some(
    ({ verdict }) => verdict === 'changes' || verdict === 'not_known'
  );

/** Administrators, and AI that is signed in as one: no app reads as them. */
const AS_ADMIN = ['admins', 'agent_as_admin'];

/** Whether an app breaks, from who can read the columns alone. Null: an app is
 *  concerned, or the server does not say who can read them. */
export function conclusionOf({
  callers,
  canRead,
}: Rehearsal): { head: Said; notes: Said[] } | null {
  const columns = canRead?.columns ?? [];
  const concerned = callers.filter(
    ({ verdict }) => verdict === 'changes' || verdict === 'not_known'
  );
  if (
    !columns.length ||
    canRead?.more ||
    callers.some(({ kind }) => !AS_ADMIN.includes(kind)) ||
    !callers.length ||
    callers.some(({ why }) => why.some(({ code }) => REFUSED.includes(code)))
  ) {
    return null;
  }
  const read = columns.some(
    ({ callers, more }) =>
      more > 0 || callers.some(({ kind }) => !AS_ADMIN.includes(kind))
  );
  const kinds = new Set(
    (concerned.length ? concerned : callers).map(c => c.kind)
  );
  const who = kinds.size > 1 ? 'both' : kinds.has('admins') ? 'admins' : 'ai';
  const scripts = new Set(
    columns.flatMap(({ scripts }) => (scripts ?? []).map(({ name }) => name))
  );
  return {
    // The change itself, as it will be; then that no app notices it.
    head: { key: `noApp.${who}.${gotBy(callers.flatMap(c => c.columns))}` },
    notes: [
      read
        ? { key: 'noApp.same' }
        : { key: 'noApp.unread', params: { columns: few(columns) } },
      ...(scripts.size
        ? [{ key: 'noApp.scripts', params: { names: inRow([...scripts]) } }]
        : []),
    ],
  };
}

/** What the columns come as, in one word for all of them. */
function gotBy(columns: RehearsedColumn[]): string {
  const sides = columns.map(({ then }) => then);
  if (!sides.length) return 'other';
  if (sides.every(({ values }) => values === 'real')) return 'real';
  if (sides.every(({ format }) => format === 'redact')) return 'dots';
  return sides.every(({ values }) => values === 'masked') ? 'masked' : 'other';
}

/** "ssn and email"; a longer list as its number. */
const MOST_COLUMNS = 3;
const few = (columns: ColumnRef[], list = OR): string => {
  const names = new Set(columns.map(({ column }) => column));
  return names.size > MOST_COLUMNS
    ? `${names.size} columns`
    : namesOf(columns, list);
};

/** A note about what can go wrong in the program, not about what is known. */
export const isRisk = ({ key }: Said): boolean =>
  /^(many\.)?(stop\.|wouldStop|writes(ById|New))/.test(key);

/** The programs of a rehearsal, in the order of the server: those that change
 *  first, then those of which it is not known. */
export function programsOf(
  rehearsal: Rehearsal,
  when: (date: Date) => string = inText
): Program[] {
  const shown = new Map<string, string>();
  return rehearsal.callers.map(caller => {
    const same = JSON.stringify(
      caller.columns.map(c => [columnId(c), c.now, c.then])
    );
    const like = caller.columns.length ? (shown.get(same) ?? null) : null;
    if (!like && caller.columns.length) shown.set(same, caller.name);
    const refused = caller.why.filter(({ code }) => REFUSED.includes(code));
    const state = stateOf(caller, refused);
    return {
      id: callerId(caller),
      name: caller.name,
      state,
      verdict: forMany(
        caller,
        verdictOf(caller, state, refused, rehearsal, when)
      ),
      notes: notesOf(caller, state, refused, rehearsal, when).map(note =>
        forMany(caller, note)
      ),
      caller,
      like,
    };
  });
}

/** Sentences that speak of one program; administrators are several. */
const OF_ONE =
  /^(same|refused|limited|unused|onlyKind|allKinds|kinds|someKinds|notKnown|masked|real(?!s)|reads\.|canRead|whether\.|otherValues|neverRead|ofCalls|wouldStop|writes)/;
const forMany = ({ kind }: RehearsedCaller, said: Said): Said =>
  kind === 'admins' && OF_ONE.test(said.key)
    ? { ...said, key: `many.${said.key}` }
    : said;

function stateOf(caller: RehearsedCaller, refused: Counted[]): State {
  switch (caller.verdict) {
    case 'changes':
      return refused.length ? 'stops' : 'other';
    case 'same':
      return 'same';
    case 'unused':
      return 'unused';
    default:
      return 'unknown';
  }
}

const sinceOf = (
  { callsFrom }: RehearsedCaller,
  { callsSince }: Rehearsal,
  when: (date: Date) => string
): string => {
  const date = parseDfDate(callsFrom ?? callsSince?.calls);
  return date ? when(date) : '';
};

function verdictOf(
  caller: RehearsedCaller,
  state: State,
  refused: Counted[],
  rehearsal: Rehearsal,
  when: (date: Date) => string
): Said {
  const { kinds, columns, calls } = caller;
  const since = sinceOf(caller, rehearsal, when);
  if (state === 'stops') {
    const [{ code }] = refused;
    if (code === 'key_stopped') {
      return { key: caller.kind === 'agent' ? 'stopsWithKey' : 'stops' };
    }
    const limited = code === 'over_limit';
    const all = (limited && caller.limit?.calls) || (calls ?? 0);
    const from = limited ? parseDfDate(caller.limit?.from) : null;
    return {
      key: one(limited ? 'limited' : 'refused', all),
      params: {
        n: number(refused.reduce((sum, r) => sum + (r.calls ?? 0), 0)),
        calls: number(all),
        since: from ? when(from) : since,
      },
    };
  }
  if (state === 'same') return { key: 'same' };
  if (state === 'unused') {
    if (columns.length) return willGet(columns);
    return since ? { key: 'unused', params: { since } } : { key: 'unusedEver' };
  }
  if (state === 'other' && kinds) {
    const found = columns.filter(({ read, stops }) => read || stops.length);
    if (!found.length) return { key: 'reads.other' };
    const [side, ...others] = new Set(
      found.map(({ now, then }) =>
        now.values === then.values ? 'form' : then.values
      )
    );
    return {
      key: `reads.${others.length ? 'mixed' : side}${found.length > 1 ? 'Many' : ''}`,
      params: { columns: few(found, AND) },
    };
  }
  if (columns.length && rehearsal.canRead) {
    return { key: 'canRead', params: { columns: few(columns, AND) } };
  }
  if (!columns.length) return { key: 'notKnown' };
  const masked = columns.filter(({ then }) => then.values === 'masked');
  const [first] = columns;
  return columns.length === 1
    ? {
        key: masked.length ? 'maskedOne' : 'realOne',
        params: { column: first.column },
      }
    : {
        key:
          masked.length === columns.length
            ? 'masked'
            : masked.length
              ? 'otherValues'
              : 'real',
        params: { n: columns.length },
      };
}

/** For whoever has not called: what comes, not what was called. */
function willGet(columns: RehearsedColumn[]): Said {
  const gets = gotBy(columns);
  return {
    key: `willGet.${gets}`,
    params: { columns: few(columns, AND) },
  };
}

/** What stops working with the values, each code once for all its columns. */
function effects(
  columns: RehearsedColumn[],
  which: 'stops' | 'starts'
): Array<[string, RehearsedColumn[]]> {
  const by = new Map<string, RehearsedColumn[]>();
  for (const column of columns) {
    for (const { code } of column[which]) {
      // Whole values of some are still found, so they need another sentence.
      const id = code === 'filter' && column.findsExact ? 'filterExact' : code;
      by.set(id, [...(by.get(id) ?? []), column]);
    }
  }
  return [...by];
}

const CODES = [
  'filter',
  'filterExact',
  'by_id',
  'join',
  'sort',
  'group',
  'aggregate',
  'write_refused',
];
const WITHOUT_NUMBER = [
  'signs_in_with_key',
  'no_log',
  'with_key',
  'not_told_apart',
];
const REASONS = [
  'not_recorded',
  'shape_incomplete',
  'list_over_25',
  'related',
  'routine',
  'description',
  'script',
  'insert_values',
  'record_filter',
  'path',
  'signs_in_with_key',
  'no_log',
  'not_told_apart',
];

/** Why it is not known, the reason with the most calls by its name. */
function reasonsOf(
  { notKnown, kind }: RehearsedCaller,
  { callsSince }: Rehearsal,
  when: (date: Date) => string
): Said[] {
  const [first, ...others] = notKnown
    .filter(({ code }) => REASONS.includes(code))
    .sort((a, b) => (b.calls ?? 0) - (a.calls ?? 0));
  if (!first) return [];
  const { code } = first;
  const from = parseDfDate(callsSince?.fields);
  const key =
    code === 'not_recorded' && !from
      ? 'not_dated'
      : code === 'not_told_apart' && kind === 'agent'
        ? 'with_key'
        : code;
  const n = first.calls ?? 0;
  const rest = others.reduce((sum, { calls }) => sum + (calls ?? 0), 0);
  return [
    {
      key: `reason.${WITHOUT_NUMBER.includes(key) ? key : one(key, n)}`,
      params: { n: number(n), from: from ? when(from) : '' },
    },
    ...(rest
      ? [{ key: one('reason.others', rest), params: { n: number(rest) } }]
      : []),
  ];
}

/** How many of the kinds of calls are concerned. */
function countOf({
  total,
  same,
  changes,
  notKnown,
}: NonNullable<RehearsedCaller['kinds']>): Said {
  const params = { total, same, changes, unknown: notKnown };
  if (total === 1) return { key: 'onlyKind' };
  if (changes === total) return { key: 'allKinds', params };
  return {
    key: `${same ? 'kinds' : 'someKinds'}${notKnown ? 'Unknown' : ''}`,
    params,
  };
}

/** It can read the column, and the record does not tell whether it does. */
function whetherItReads(
  { notKnown }: RehearsedCaller,
  { callsSince }: Rehearsal,
  when: (date: Date) => string
): Said {
  const codes = notKnown.map(({ code }) => code);
  const from = parseDfDate(callsSince?.fields);
  if (codes.includes('no_log')) return { key: 'whether.no_log' };
  return codes.includes('not_recorded') && from
    ? { key: 'whether.before', params: { from: when(from) } }
    : { key: 'whether.other' };
}

function notesOf(
  caller: RehearsedCaller,
  state: State,
  refused: RehearsedCaller['why'],
  rehearsal: Rehearsal,
  when: (date: Date) => string
): Said[] {
  const { calls, callsBy, columns, kinds, notKnown, writes } = caller;
  const since = sinceOf(caller, rehearsal, when);
  const notes: Said[] = [];
  if (state === 'stops') {
    for (const { code, table, verb, service, calls: n } of refused) {
      if (code === 'key_stopped') {
        if (calls) {
          notes.push({
            key: one('stopped', calls),
            params: { calls: number(calls), since },
          });
        } else notes.push({ key: 'stoppedUnused' });
      } else if (code === 'not_allowed') {
        notes.push({
          key: one('notAllowed', n ?? 0),
          params: { what: `${verb} ${table || service}`, n: number(n ?? 0) },
        });
      } else if (rehearsal.limit) {
        // With one counter for several, it need not have made so many itself.
        const { rate, period, shared } = rehearsal.limit;
        notes.push({
          key: `${shared ? 'limitShared' : 'limit'}.${period}`,
          params: { rate: number(rate) },
        });
      }
    }
  }
  if (state === 'unused' && columns.length && !AS_ADMIN.includes(caller.kind)) {
    notes.push(
      since ? { key: 'noCall', params: { since } } : { key: 'noCallEver' }
    );
  }
  if (state === 'same' && calls && columns.length) {
    notes.push({
      key: one('neverRead', calls),
      params: { calls: number(calls), since, columns: namesOf(columns) },
    });
  }
  if (state === 'unknown' && columns.length && rehearsal.canRead) {
    notes.push(whetherItReads(caller, rehearsal, when));
  }
  const stops = effects(columns, 'stops');
  for (const [code, found] of stops) {
    if (CODES.includes(code)) {
      notes.push({
        key: `stop.${code}`,
        params: {
          columns: namesOf(found, code === 'aggregate' ? AND : OR),
        },
      });
    }
  }
  const [joined, found] = [true, false].map(join =>
    effects(columns, 'starts')
      .filter(([code]) => (code === 'join') === join)
      .flatMap(([, of]) => of)
  );
  if (found.length) {
    notes.push({ key: 'starts', params: { columns: namesOf(found) } });
  }
  if (joined.length) {
    notes.push({ key: 'startsJoin', params: { columns: namesOf(joined) } });
  }
  const masked = columns.filter(becomesMasked);
  if (state === 'other' && masked.length && !stops.length && !refused.length) {
    notes.push({ key: 'noStops' });
  }
  if (state === 'other' && kinds) notes.push(countOf(kinds));
  if (state === 'other' && callsBy?.changes && calls) {
    notes.push({
      key: one('ofCalls', calls),
      params: { n: number(callsBy.changes), calls: number(calls), since },
    });
  }
  if (state !== 'same' && state !== 'unused') {
    notes.push(...reasonsOf(caller, rehearsal, when));
    const hidden = masked.filter(c => !c.findsExact && !c.stops.length);
    if (notKnown.length && hidden.length) {
      notes.push({ key: 'wouldStop', params: { columns: namesOf(hidden) } });
    }
  }
  if (writes.length && masked.length) {
    const lost = writes.filter(
      ({ service, table, byId }) =>
        byId === false &&
        !masked.some(
          c =>
            c.service === service &&
            c.table === table &&
            c.stops.some(({ code }) => code === 'write_refused')
        )
    );
    if (lost.length) {
      notes.push({
        key: 'writesById',
        params: { tables: inRow(lost.map(({ table }) => table)) },
      });
    }
    const added = masked.filter(c =>
      writes.some(
        ({ service, table, inserts }) =>
          inserts && c.service === service && c.table === table
      )
    );
    notes.push({ key: writesKey(added.map(({ then }) => then.json === null)) });
  }
  return notes;
}

const DATES = ['date', 'datetime'];
/** Every value comes as the same one. */
const ONE_VALUE = ['redact', 'null'];
/** What else stops working, by the code of the server. */
const LEFT_OUT = [
  ['sort', 'sort'],
  ['aggregate', 'sum'],
  ['join', 'join'],
  ['write_refused', 'write'],
] as const;

/** What a program can no longer do, for one line before the button. Empty where
 *  nothing is known to break. */
export function breaksOf({ columns, calls, callsBy }: RehearsedCaller): Said[] {
  const found: Said[] = [];
  const add = (key: string, some: RehearsedColumn[], list = AND) => {
    const n = new Set(some.map(({ column }) => column)).size;
    if (n) {
      found.push({
        key: `breaks.${key}${n > 1 && list === AND ? 'Many' : ''}`,
        params: { columns: namesOf(some, list) },
      });
    }
  };
  const lost = columns.filter(
    ({ now, then }) =>
      then.values === 'masked' &&
      DATES.includes(now.jsonType ?? '') &&
      !DATES.includes(then.jsonType ?? '')
  );
  add('date', lost);
  add(
    'find',
    columns.filter(({ stops }) =>
      stops.some(({ code }) => ['filter', 'by_id'].includes(code))
    ),
    OR
  );
  add(
    'group',
    columns.filter(
      c =>
        c.then.values === 'masked' &&
        (c.stops.some(({ code }) => code === 'group') ||
          (!lost.includes(c) &&
            isShared(c.class) &&
            ONE_VALUE.includes(c.then.format ?? '') &&
            !ONE_VALUE.includes(c.now.format ?? '')))
    )
  );
  for (const [code, key] of LEFT_OUT) {
    add(
      key,
      columns.filter(({ stops }) => stops.some(one => one.code === code)),
      OR
    );
  }
  const known = (calls ?? 0) - (callsBy?.notKnown ?? 0);
  if (found.length && callsBy?.changes && known > 0) {
    found.push({
      key: one('breaks.calls', known),
      params: { n: number(callsBy.changes), calls: number(known) },
    });
  }
  return found;
}

/** Codes, dates and numbers of a case: many records have the same one. */
export const isShared = (kind: string | null): boolean =>
  kind === 'special_category' || tierOf(kind) === 'quasi';

/** What happens to masked values that come back. `empty`: for each column that
 *  can be written in a new record, whether it comes empty. */
export function writesKey(empty: boolean[]): string {
  if (!empty.length) return 'writes';
  if (empty.every(Boolean)) return 'writesNewEmpty';
  return empty.some(Boolean) ? 'writesNewSome' : 'writesNew';
}

/** Those that go on as today: who has the same role by name and with what it
 *  keeps, the others in one line. `aboutColumns`: values change, and not only
 *  who may call. */
export function asToday(
  unchanged: Unchanged[],
  aboutColumns = true
): {
  named: Array<{ name: string; note: Said }>;
  others: string;
} {
  const close = unchanged.filter(({ because }) => because === 'same_role');
  const named = close.slice(0, MOST_NAMED);
  return {
    named: named.map(({ name, values }) => ({
      name,
      note: {
        key: `keeps.${aboutColumns ? (values ?? 'nothing') : 'role'}`,
      },
    })),
    others: inRow(
      unchanged.filter(c => !named.includes(c)).map(({ name }) => name)
    ),
  };
}
const MOST_NAMED = 3;
