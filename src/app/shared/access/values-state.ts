import {
  Classified,
  ColumnRef,
  RealValues,
  Sight,
  Values,
  ValuesCaller,
  Who,
  callerOf,
  columnId,
  columnsFor,
  inRow,
  readersOf,
} from './real-values';
import { firstNames } from './sharing';

type Translate = (key: string, params?: Record<string, unknown>) => string;

/**
 * The one place that says what somebody gets of personal data.
 * `real`: at least one column known to be personal comes as it is stored.
 * `check`: none of these does, but columns nobody has decided about do.
 * `masked`: neither. `none`: it reads no personal data.
 */
export type ValuesState = 'real' | 'check' | 'masked' | 'none';

export interface CallerState {
  state: ValuesState;
  /** Known to be personal, and it gets them as they are stored. */
  real: ColumnRef[];
  /** Nobody has decided about them, and it gets them as they are stored. */
  check: ColumnRef[];
  /** Known to be personal, and it gets them masked. */
  masked: ColumnRef[];
}

/** The same for everybody but the administrators. */
export interface StateOfAll extends CallerState {
  /** Who gets real values, by name. */
  names: string[];
  /** So many of them read personal data. */
  readers: number;
}

const ADMINS = ['admins', 'agent_as_admin'];
/** More names than this say less than their number. */
const MOST_NAMED = 3;

export const isAdminCaller = ({ kind }: Pick<ValuesCaller, 'kind'>) =>
  ADMINS.includes(kind);

const once = (columns: ColumnRef[]): ColumnRef[] => [
  ...new Map(columns.map(c => [columnId(c), c])).values(),
];

const stateFor = (
  real: ColumnRef[],
  check: ColumnRef[],
  masked: ColumnRef[]
): CallerState => ({
  state: real.length
    ? 'real'
    : check.length
      ? 'check'
      : masked.length
        ? 'masked'
        : 'none',
  real,
  check,
  masked,
});

/** What one caller gets, everywhere or of one API or table. A column somebody
 *  gave this caller as it is stored is no open question any more. */
export function stateOf(
  { active, reads, waiting: undecided = [], exceptions = [] }: ValuesCaller,
  service?: string,
  table?: string
): CallerState {
  if (!active) return stateFor([], [], []);
  const here = (c: { service: string; table: string }) =>
    (!service || c.service === service) && (!table || c.table === table);
  const chosen = new Set(
    exceptions
      .filter(({ values, forLink }) => values === 'real' && !forLink)
      .map(columnId)
  );
  const waiting = undecided.filter(column => !chosen.has(columnId(column)));
  const open = new Set(waiting.map(columnId));
  const real = undecided.filter(
    column => here(column) && chosen.has(columnId(column))
  );
  const check = waiting.filter(here);
  const masked: ColumnRef[] = [];
  for (const read of reads.filter(here)) {
    for (const { name: column, gets, waits } of read.columns) {
      const ref = { service: read.service, table: read.table, column };
      if (gets === 'masked') masked.push(ref);
      else if (gets === 'real') {
        const waitsHere = waits && !chosen.has(columnId(ref));
        (waitsHere || open.has(columnId(ref)) ? check : real).push(ref);
      }
    }
  }
  return stateFor(once(real), once(check), once(masked));
}

/** Keys, agents and people together; the administrators are not in it. */
export function stateOfAll(values: RealValues, service?: string): StateOfAll {
  const all = values.callers
    .filter(caller => caller.active && !isAdminCaller(caller))
    .map(caller => ({ caller, ...stateOf(caller, service) }));
  const of = (key: 'real' | 'masked') => once(all.flatMap(one => one[key]));
  return {
    ...stateFor(of('real'), toCheckIn(values, [], service).now, of('masked')),
    names: [
      ...new Set(
        all
          .filter(({ state }) => state === 'real')
          .map(({ caller }) => caller.name)
      ),
    ],
    readers: all.filter(({ state }) => state !== 'none').length,
  };
}

/** Columns nobody has decided about. */
export interface ToCheck {
  /** Probably personal, and a key, an agent or a person gets them as they are
   *  stored: the number of every page. */
  now: ColumnRef[];
  /** The others: at most administrators get them, or nothing hints at
   *  personal data. */
  later: ColumnRef[];
}

/** The one answer to "how many are to check", and whom it reaches. `all`: every
 *  column that waits, whoever gets it. */
export function toCheckIn(
  values: RealValues,
  all: ColumnRef[] = [],
  service?: string,
  table?: string
): ToCheck {
  const now = once(
    values.callers
      .filter(caller => caller.active && !isAdminCaller(caller))
      .flatMap(caller => stateOf(caller, service, table).check)
  );
  const first = new Set(now.map(columnId));
  return {
    now,
    later: once(all).filter(
      column =>
        !first.has(columnId(column)) &&
        (!service || column.service === service) &&
        (!table || column.table === table)
    ),
  };
}

/** The keys, agents and people such a column reaches, by name. */
export const reachedBy = (
  { callers }: RealValues,
  column: ColumnRef
): string[] => [
  ...new Set(
    callers
      .filter(
        caller =>
          caller.active &&
          !isAdminCaller(caller) &&
          stateOf(caller, column.service, column.table).check.some(
            one => columnId(one) === columnId(column)
          )
      )
      .map(({ name }) => name)
  ),
];

/** Undecided columns of a table that somebody gets as they are stored. */
export function toCheckOf(
  values: RealValues | null,
  who: Who,
  service: string,
  table: string,
  columns: Classified[]
): string[] {
  const listed = values && callerOf(values, who);
  if (listed?.waiting) {
    return stateOf(listed, service, table).check.map(({ column }) => column);
  }
  const waits = columns.filter(c => c.waits);
  const got = columnsFor(values, who, service, table, waits);
  return waits.map(({ name }) => name).filter(name => got.get(name) === 'real');
}

/** The state of somebody for one table, by its personal columns. */
export function sightOf(
  values: RealValues | null,
  who: Who,
  service: string,
  table: string,
  columns: Classified[]
): Sight {
  const known = columns.filter(c => !c.waits);
  const got = columnsFor(values, who, service, table, known);
  if (got.size < known.length) return 'unknown';
  const real = [...got.values()].filter(v => v === 'real').length;
  if (real) return real === known.length ? 'clear' : 'partly';
  if (toCheckOf(values, who, service, table, columns).length)
    return known.length ? 'check' : 'undecided';
  return known.length ? 'masked' : 'none';
}

/** Some of what a caller reads is personal and comes as it is stored. */
export const getsReal = (
  caller: ValuesCaller,
  service?: string,
  table?: string
): boolean => stateOf(caller, service, table).state === 'real';

/** Who of the administrators, and AI in their name, gets personal data of an
 *  API as it is stored. */
export const adminsWithReal = (values: RealValues, service: string): string[] =>
  readersOf(values)
    .filter(
      c => isAdminCaller(c) && c.reads.some(read => read.service === service)
    )
    // The administrators first.
    .sort((a, b) => +(a.kind !== 'admins') - +(b.kind !== 'admins'))
    .flatMap(c =>
      getsReal(c, service)
        ? [c.name]
        : (c.peopleReal ?? []).map(({ name }) => name)
    )
    .filter((name, i, all) => all.indexOf(name) === i);

/** The side of the switch a caller is on. Null: it was given real values, and
 *  all it reads are columns nobody has decided about. */
export function sideOf(caller: ValuesCaller): Values | null {
  const { state, masked } = stateOf(caller);
  if (state === 'real' || state === 'masked') return state;
  return state === 'check'
    ? masked.length || caller.values === 'masked'
      ? 'masked'
      : null
    : caller.values;
}

/** Columns it gets nothing of until somebody has decided what they are. */
const heldOf = ({ reads }: ValuesCaller): ColumnRef[] =>
  reads.flatMap(({ service, table, columns }) =>
    columns
      .filter(({ gets }) => gets === 'held')
      .map(({ name: column }) => ({ service, table, column }))
  );

/** The columns that a caller gets otherwise than its side says, by name, or,
 *  where that is fewer, the only ones it gets so. A linked key follows the one
 *  it links to, so it is not named beside it. */
export function otherwise(caller: ValuesCaller): {
  columns: string[];
  only: boolean;
} {
  const { real, masked: covered } = stateOf(caller);
  const masked = [...covered, ...heldOf(caller)];
  const linked = new Set(
    (caller.exceptions ?? []).filter(e => e.forLink).map(columnId)
  );
  const names = (columns: ColumnRef[]) => [
    ...new Set(
      columns.filter(c => !linked.has(columnId(c))).map(({ column }) => column)
    ),
  ];
  if (!real.length || !masked.length) return { columns: [], only: false };
  const [few, rest] = [names(real), names(masked)];
  return few.length < rest.length
    ? { columns: few, only: true }
    : { columns: rest, only: false };
}

/** Keys, agents and people that can read personal data of an API. */
export interface ReadersAt {
  all: ValuesCaller[];
  /** Those of them that get real values. */
  real: ValuesCaller[];
  /** So many columns go out like that. */
  columns: number;
}

export function readersAt(values: RealValues, service: string): ReadersAt {
  const all = readersOf(values).filter(
    c => !isAdminCaller(c) && c.reads.some(read => read.service === service)
  );
  return {
    all,
    real: all.filter(c => getsReal(c, service)),
    columns: stateOfAll(values, service).real.length,
  };
}

/** Data masking with exactly the columns that a state speaks of; `caller` is
 *  "key:4", left out for everybody. */
export const stateLink = (
  state: 'real' | 'check',
  service?: string | null,
  caller?: Pick<ValuesCaller, 'kind' | 'id'>
): { path: string; query: Record<string, string> } => ({
  path: '/api-security/data-masking',
  query: {
    filter: state,
    ...(service && { service }),
    ...(caller && { caller: `${caller.kind}:${caller.id}` }),
  },
});

/** "Real values", "Masked, 2 to check" or "Masked". */
export function stateSaid(
  { state, check, masked }: CallerState,
  t: Translate
): string {
  // Without a masked column nothing says that it would be masked.
  const key = state === 'check' && !masked.length ? 'onlyCheck' : state;
  return t(`valuesState.${key}`, { n: check.length });
}

/** What a key made from now on gets of a personal column. */
export const newKeyGets = (
  { newKeys, newKeysColumns = [] }: RealValues,
  column: ColumnRef
): Values =>
  newKeysColumns.find(c => columnId(c) === columnId(column))?.values ?? newKeys;

/** Columns that new keys get otherwise than in general, by name. */
export const newKeysBut = ({
  newKeys,
  newKeysColumns = [],
}: RealValues): string => {
  const differ = newKeysColumns.filter(({ values }) => values !== newKeys);
  return firstNames([...new Set(differ.map(({ column }) => column))]);
};

/** Nothing personal goes out as stored to a key that is made later. */
export const newKeysMasked = (
  { newKeys, newKeysColumns = [] }: RealValues,
  service?: string
): boolean =>
  newKeys === 'masked' &&
  !newKeysColumns.some(
    c => c.values === 'real' && (!service || c.service === service)
  );

/** The state of all of them as a line: for a cell, a step or a sentence. */
export interface StateLine {
  state: ValuesState;
  names: string[];
  /** So many undecided columns come as stored. */
  check: number;
  /** Something known to be personal comes masked. */
  masks: boolean;
  /** The next key would get real values. */
  soFar: boolean;
}

export function lineOf(values: RealValues, service?: string): StateLine {
  const { state, names, check, masked } = stateOfAll(values, service);
  return {
    state,
    names,
    check: check.length,
    masks: !!masked.length,
    soFar: !newKeysMasked(values, service),
  };
}

/** The lines of several APIs as one. */
export function joinLines(lines: StateLine[]): StateLine {
  const names = [...new Set(lines.flatMap(line => line.names))];
  const check = lines.reduce((n, line) => n + line.check, 0);
  const masks = lines.some(line => line.masks);
  return {
    state: names.length ? 'real' : check ? 'check' : masks ? 'masked' : 'none',
    names,
    check,
    masks,
    soFar: lines.some(line => line.soFar),
  };
}

/** "Real values for Billing, Desk", "Masked for every key, 2 to check",
 *  without a full stop. */
export function lineWords({ state, names, check, masks, soFar }: StateLine): {
  key: string;
  params: Record<string, unknown>;
} {
  const named = names.length > MOST_NAMED ? MOST_NAMED - 1 : MOST_NAMED;
  const more = Math.max(0, names.length - named);
  const params = { names: inRow(names.slice(0, named)), more, n: check };
  const said = (key: string) => ({ key: `valuesState.${key}`, params });
  if (state === 'real') return said(more ? 'forMore' : 'for');
  if (state === 'check') return said(masks ? 'everyCheck' : 'onlyCheck');
  const then = soFar ? 'SoFar' : '';
  return said(`${state === 'masked' ? 'every' : 'unread'}${then}`);
}

export function stateOfAllSaid(
  values: RealValues,
  t: Translate,
  service?: string
): string {
  const { key, params } = lineWords(lineOf(values, service));
  return t(key, params);
}

/** What administrators get of personal data. `both`: real values, also in an AI
 *  tool. `only`: the tool gets them covered. `ai`: the other way round.
 *  `people`: covered, but for those in `names`. `none`: covered for both. */
export interface AdminsGet {
  who: 'both' | 'only' | 'ai' | 'people' | 'none';
  /** Of what reaches them as it is stored, some comes covered all the same. */
  some: boolean;
  /** Which, where that can be said in a few names. */
  but: string[];
  names: string[];
}

/** The one place that says what administrators and AI in their name get, of
 *  everything, an API or a table. Null: it holds no personal data. */
export function adminsGet(
  values: RealValues,
  service?: string,
  table?: string
): AdminsGet | null {
  if (!values.present) return { who: 'both', some: false, but: [], names: [] };
  const callers = readersOf(values).filter(isAdminCaller);
  const admins = callers.find(({ kind }) => kind === 'admins');
  const ai = callers.find(({ kind }) => kind === 'agent_as_admin');
  const [own, theirs] = [admins, ai].map(c => {
    const { real, masked } = c
      ? stateOf(c, service, table)
      : { real: [], masked: [] };
    return {
      all: [...real, ...masked].map(columnId),
      real: real.map(columnId),
    };
  });
  if (!own.all.length && !theirs.all.length) return null;
  const names = (admins?.peopleReal ?? []).map(({ name }) => name);
  const got = (who: AdminsGet['who']): AdminsGet => ({
    who,
    some: false,
    but: [],
    names: who === 'people' ? names : [],
  });
  if (!own.real.length && names.length) return got('people');
  if (!own.real.length && !theirs.real.length) return got('none');
  const who = !own.real.length ? 'ai' : theirs.real.length ? 'both' : 'only';
  // Said for both of them only where both get the same.
  const { all, real } = who === 'ai' ? theirs : own;
  const same =
    who !== 'both' ||
    [...theirs.real].sort().join() === [...real].sort().join();
  const but = [
    ...new Set(
      all
        .filter(id => !real.includes(id))
        .map(id => id.slice(id.lastIndexOf('.') + 1))
    ),
  ];
  return {
    ...got(who),
    some: !same || but.length > 0,
    but: same && but.length <= MOST_NAMED ? but : [],
  };
}

/** The same as a sentence of its own. */
export function adminsSaid(
  values: RealValues,
  t: Translate,
  service?: string,
  table?: string
): string {
  const got = adminsGet(values, service, table);
  if (!got) return '';
  const { who, some, but, names } = got;
  const said = (key: string, params?: Record<string, unknown>) =>
    t(`valuesState.admins.${key}`, params);
  if (who === 'people') return said(who, { names: inRow(names) });
  if (who === 'none') return said('masked');
  if (!some) return said(who);
  return but.length
    ? said(`${who}But`, { columns: inRow(but) })
    : said(`${who}Some`);
}

/**
 * Who gets personal data as it is stored and who gets it masked, in the same
 * words on every page: keys, agents and people first, administrators after
 * them.
 */
export function valuesSaid(
  values: RealValues,
  t: Translate,
  service?: string
): string {
  const admins = adminsSaid(values, t, service);
  return [
    `${stateOfAllSaid(values, t, service)}.`,
    ...(admins ? [admins] : []),
  ].join(' ');
}
