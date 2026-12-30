import {
  AccessRow,
  VERB,
  tableVerbs,
  verbsFor,
} from 'src/app/shared/access/access-rule';
import type { Limit, Reach, Verb } from 'src/app/shared/rules/rules.types';
import { VERBS } from 'src/app/shared/rules/rules.types';
import {
  ColumnChoice,
  ColumnGets,
  SaidColumn,
  TableColumn,
  choiceOf,
  choicesOf,
  getsFor,
  presetOf,
} from 'src/app/shared/access/caller-columns';
import { Way, wayOf } from 'src/app/shared/access/what-arrives';

/** A condition on the rows of a table, as roles keep them. */
export interface RowFilter {
  name: string;
  operator: string;
  value: string;
}
/** What a condition can be made with here. Others stay as they are. */
export const OPERATORS = [
  '=',
  '!=',
  '>',
  '>=',
  '<',
  '<=',
  'contains',
  'starts with',
  'ends with',
  'is null',
  'is not null',
] as const;

export const needsValue = (operator: string): boolean =>
  !/^(is null|is not null)$/i.test(operator);

/** It says something: a column, and a value where one is needed. */
export const isWhole = ({ name, operator, value }: RowFilter): boolean =>
  !!name.trim() && (!needsValue(operator) || `${value ?? ''}`.trim() !== '');

/** A stored line of a role. */
export interface RoleLine {
  service: string | null;
  component: string | null;
  verbMask: number;
  requestorMask: number;
  filters: RowFilter[];
  filterOp: string;
}

/** What somebody gets of one table. */
export interface TableAccess {
  verbs: Verb[];
  filters: RowFilter[];
  filterOp?: string;
  /** For whom its line is, as stored: apps, or scripts as well. */
  from?: number;
}

/** What somebody gets of one API. */
export interface ApiAccess {
  /** Same for all tables, also those that are added later. */
  every: Verb[] | null;
  tables: Record<string, TableAccess>;
  /** Of an API without tables. */
  whole: Verb[] | null;
  /** Lines about procedures and the like, and those only for scripts, which
   *  stay as they are. */
  rest: RoleLine[];
  /** For whom the line about all of it is, that of the list of tables, and a
   *  line that is new here. Missing: apps, and scripts that run for them.
   *  A list of 0: it reads single tables and cannot list them, which stays. */
  from?: { every?: number; list?: number; others?: number };
  /** The line about the whole API, which stays as long as what it says about
   *  tables does. */
  star?: Star;
}

interface Star {
  lines: RoleLine[];
  /** What a table gets from it, and whether another line says that instead. */
  verbs: Verb[];
  under: boolean;
  /** A line for every API gives something here, too. A draft leaves it. */
  all: boolean;
  /** Of `rest`: what stands for it once it is taken apart. */
  parts: string[];
}

export type CallerIs = 'key' | 'agent';

/** Somebody who gets something with this draft. */
export interface DraftCaller {
  ref: number;
  name: string;
  kind: CallerIs;
  /** It is there already, with this role; `rights` is what the draft starts
   *  from. */
  existing: { role: number; caller: string | null; rights: string } | null;
  /** Its role is a copy of this one's. */
  like: { caller: string; name: string } | null;
  /** A key that is there and gets this new role instead of the one it had. */
  moves: number | null;
  /** Of a new role, where another one has the name of the caller. */
  roleName: string | null;
  /** Of a new role: what it is for. */
  about?: string | null;
  access: Record<string, ApiAccess>;
  /** The same before the draft. */
  before: Record<string, ApiAccess>;
  /** APIs whose lines are sent; for the others nothing changes. */
  touched: string[];
  limit: Limit | null;
  /** The limit it had. */
  hadLimit: Limit | null;
  /** Limits of other periods: from a sentence or a draft that was prepared. */
  also?: readonly Limit[];
  /** Why it gets personal data of a table as stored: `api.table`. */
  real: Record<string, string>;
  /** How it gets single columns, where somebody chose: `api.table.column`.
   *  For this caller only. */
  columns: Record<string, Way>;
  /** Tables of which it gets nothing but these columns: `api.table`. */
  only: Record<string, readonly string[]>;
}

export type DraftColumn = TableColumn;
export const placeOf = (api: string, table: string): string =>
  `${api}.${table}`;

export const emptyAccess = (): ApiAccess => ({
  every: null,
  tables: {},
  whole: null,
  rest: [],
});

export const newCaller = (
  ref: number,
  more: Partial<DraftCaller> = {}
): DraftCaller => ({
  ref,
  name: '',
  kind: 'key',
  existing: null,
  like: null,
  moves: null,
  roleName: null,
  access: {},
  before: {},
  touched: [],
  limit: null,
  hadLimit: null,
  real: {},
  columns: {},
  only: {},
  ...more,
});

const BITS: Record<Verb, number> = {
  read: VERB.GET,
  create: VERB.POST,
  change: VERB.PUT | VERB.PATCH,
  delete: VERB.DELETE,
};
const LETTER: Record<Verb, string> = {
  read: 'r',
  create: 'c',
  change: 'u',
  delete: 'd',
};
export const verbsOf = (mask: number): Verb[] =>
  VERBS.filter(verb => mask & BITS[verb]);
/** "cd": create and delete. */
export const verbsIn = (letters: string): Verb[] =>
  VERBS.filter(verb => letters.includes(LETTER[verb]));
export const lettersOf = (verbs: readonly Verb[]): string =>
  VERBS.filter(verb => verbs.includes(verb))
    .map(verb => LETTER[verb])
    .join('');
const sameVerbs = (a: readonly Verb[], b: readonly Verb[]) =>
  lettersOf(a) === lettersOf(b);

const API_CALLER = 1;
/** Over the API, and from scripts that run for the caller. */
const API_AND_SCRIPTS = 3;
const plain = (component: string | null) =>
  (component ?? '').replace(/^\/+|\/+$/g, '');
const isTableLine = ({ component }: RoleLine) =>
  /^_table(\/|$)/i.test(plain(component));
const isStar = ({ component }: RoleLine) =>
  ['', '*'].includes(plain(component));
const isForApps = ({ requestorMask }: RoleLine) =>
  !!(requestorMask & API_CALLER);

/** For whom these lines are, all of them; nobody is let in with a change that
 *  is about something else. */
const fromOf = (lines: readonly RoleLine[]): number | undefined =>
  lines.length
    ? lines.reduce((mask, line) => mask & line.requestorMask, API_AND_SCRIPTS)
    : undefined;

/** Reads the lines of a role for one API. */
export function accessFrom(
  lines: readonly RoleLine[],
  api: string,
  kind: 'tables' | 'whole',
  tables: readonly string[]
): ApiAccess {
  const own = lines.filter(({ service }) => !service || service === api);
  const rows: AccessRow[] = own.map(
    ({ service, component, verbMask, requestorMask }) => ({
      service,
      component,
      verbMask,
      requestorMask,
    })
  );
  const forApps = own.filter(isForApps);
  const forScripts = own.filter(line => !isForApps(line));
  const from = { others: fromOf(forApps) };
  if (kind === 'whole') {
    const whole = verbsOf(verbsFor(rows, api, '_any/1', API_CALLER));
    return {
      ...emptyAccess(),
      whole: whole.length ? whole : null,
      rest: [
        ...forApps.filter(line => line.service && !isStar(line)),
        ...forScripts,
      ],
      from: { ...from, every: fromOf(forApps.filter(isStar)) },
    };
  }
  const at = (...components: string[]) =>
    forApps.filter(({ component }) =>
      components.includes(plain(component).toLowerCase())
    );
  const access: ApiAccess = {
    ...emptyAccess(),
    from: {
      ...from,
      every: fromOf(at('_table/*')) ?? fromOf(forApps.filter(isStar)),
      list:
        fromOf(at('_table')) ??
        fromOf(forApps.filter(isStar)) ??
        (forApps.some(isTableLine) && !at('_table/*').length ? 0 : undefined),
    },
  };
  // What a table that nobody has made yet would get.
  const later = verbsOf(tableVerbs(rows, api, '\u0001'));
  if (later.length) access.every = later;
  for (const table of tables) {
    const verbs = verbsOf(tableVerbs(rows, api, table));
    const path = `_table/${table}`.toLowerCase();
    const [line] = at(`${path}/*`);
    const whom = fromOf(at(`${path}/*`, path));
    if (verbs.length || (access.every && !sameVerbs(verbs, access.every))) {
      access.tables[table] = {
        verbs,
        filters: line?.filters ?? [],
        filterOp: line?.filterOp ?? 'AND',
        ...(whom && { from: whom }),
      };
    }
  }
  const star = forApps.find(isStar);
  access.rest = [
    ...forApps.filter(line => !isTableLine(line) && !isStar(line)),
    ...forScripts,
  ];
  if (star) {
    // The star is about these as well, where a draft takes it apart.
    const parts: string[] = [];
    access.star = {
      // One about all APIs is not among those a draft replaces.
      lines: forApps.filter(line => line.service && isStar(line)),
      verbs: later,
      under: at('_table/*').length > 0,
      all: forApps.some(line => !line.service && isStar(line)),
      parts,
    };
    for (const part of ['_schema', '_proc', '_func']) {
      const component = `${part}/*`;
      if (!access.rest.some(line => plain(line.component) === component)) {
        access.rest.push({ ...star, service: api, component, filters: [] });
        parts.push(component);
      }
    }
  }
  return access;
}

export const gets = (
  access: ApiAccess | undefined,
  table: string | null
): readonly Verb[] =>
  !access
    ? []
    : table === null
      ? (access.whole ?? [])
      : (access.tables[table]?.verbs ?? access.every ?? []);

/** What the server gives for `_table/*`, or for `*` of the API, it gives of
 *  every table: a line about one of them can add to it and take nothing from
 *  it. Only a line for every API stands back behind one about a table. */
const lessThanEvery = (access: ApiAccess, verbs: readonly Verb[]): boolean =>
  !!access.every?.some(verb => !verbs.includes(verb)) &&
  !(starOf(access) && !access.star?.under && !access.star?.lines.length);

export function withVerbs(
  access: ApiAccess,
  table: string | null,
  verbs: Verb[],
  /** The tables of the API, for one that gets all of them so far. */
  all: readonly string[] = []
): ApiAccess {
  if (table === null) return { ...access, whole: verbs.length ? verbs : null };
  const { every } = access;
  if (every && lessThanEvery(access, verbs)) {
    // The others by their names, and none that comes later.
    const tables = Object.fromEntries(
      [...new Set([...all, ...Object.keys(access.tables)])].map(name => [
        name,
        {
          ...(access.from?.every && { from: access.from.every }),
          ...(access.tables[name] ?? { filters: [], verbs: [...every] }),
        },
      ])
    );
    return withVerbs({ ...access, every: null, tables }, table, verbs);
  }
  const known = access.tables[table];
  const tables = { ...access.tables };
  if (!verbs.length && !access.every) delete tables[table];
  else tables[table] = { ...(known ?? { filters: [] }), verbs };
  return { ...access, tables };
}

/** The tables it gets, of those there are. */
export const tablesOf = (
  access: ApiAccess | undefined,
  all: readonly string[],
  verb?: Verb
): string[] =>
  all.filter(table => {
    const verbs = gets(access, table);
    return verb ? verbs.includes(verb) : verbs.length > 0;
  });

export const reachOf = (
  access: ApiAccess | undefined,
  table: string | null
): Reach => ({
  verbs: gets(access, table),
  filtered: !!(table && access?.tables[table]?.filters.length),
});

/** A line of a role in the body of a draft. */
export interface BodyLine {
  service: string;
  component: string;
  can: string;
  filters: RowFilter[];
  filterOp?: string;
  requestorMask?: number;
}
/** The line about the whole API, where it still says what tables get. */
const starOf = ({ star, every }: ApiAccess): Star | undefined =>
  star && every?.length && (star.under || sameVerbs(every, star.verbs))
    ? star
    : undefined;

/** The lines for one API of one role. */
export function linesFor(
  api: string,
  access: ApiAccess,
  agent = false
): BodyLine[] {
  const line = (
    component: string,
    verbs: readonly Verb[],
    more: Partial<BodyLine> = {}
  ): BodyLine => ({
    service: api,
    component,
    can: lettersOf(verbs),
    filters: [],
    requestorMask: API_AND_SCRIPTS,
    ...more,
  });
  const others = access.from?.others ?? API_AND_SCRIPTS;
  const all = access.from?.every ?? others;
  const asStored = (one: RoleLine) =>
    line(`${one.component ?? ''}`, verbsOf(one.verbMask), {
      filters: one.filters,
      ...(one.filters.length && { filterOp: one.filterOp }),
      requestorMask: one.requestorMask,
    });
  const star = starOf(access);
  const rest = access.rest
    .filter(({ component }) => !star?.parts.includes(component ?? ''))
    .map(asStored);
  if (access.whole) {
    return [line('*', access.whole, { requestorMask: all }), ...rest];
  }
  const lines: BodyLine[] = [];
  const named = Object.entries(access.tables);
  const { every } = access;
  if (star) lines.push(...star.lines.map(asStored));
  // Without it the line for every API would count here.
  if (!every && access.star?.all) {
    lines.push(line('_table/*', [], { requestorMask: all }));
  }
  if (every?.length && (!star || star.under)) {
    lines.push(line('_table/*', every, { requestorMask: all }));
  }
  for (const [table, { verbs, filters, filterOp, from }] of named) {
    if (!verbs.length && !every) continue;
    const requestorMask = from ?? (every ? all : others);
    if (
      every &&
      !filters.length &&
      sameVerbs(verbs, every) &&
      requestorMask === all
    ) {
      continue;
    }
    lines.push(
      line(`_table/${table}/*`, verbs, {
        requestorMask,
        filters,
        ...(filters.length && { filterOp: filterOp ?? 'AND' }),
      })
    );
    // Closed as a whole: the table itself and everything below it.
    if (every && !verbs.length) {
      lines.push(line(`_table/${table}`, [], { requestorMask }));
    }
  }
  if (!every && lines.some(({ can }) => can)) {
    const requestorMask = access.from?.list ?? others;
    if (requestorMask) {
      lines.push(line('_table/', ['read'], { requestorMask }));
    }
  }
  // An agent looks at the columns before it asks for rows.
  if (agent && lines.length) {
    const has = (component: string) =>
      !!star?.verbs.includes('read') ||
      rest.some(
        one =>
          !!((one.requestorMask ?? API_CALLER) & API_CALLER) &&
          (one.component === component || one.component === '_schema/*')
      );
    const schemas = every
      ? ['_schema/*']
      : named
          .filter(([, { verbs }]) => verbs.length)
          .map(([table]) => `_schema/${table}/*`);
    for (const schema of schemas) {
      if (!has(schema)) rest.push(line(schema, ['read']));
    }
    if (!has('_spec')) rest.push(line('_spec', ['read']));
  }
  // It looks up how a procedure is called.
  if (
    agent &&
    callsAny(access) &&
    !star?.verbs.includes('read') &&
    !rest.some(({ component }) => plain(component) === '_proc')
  ) {
    rest.push(line('_proc', ['read']));
  }
  return [...lines, ...rest];
}

export interface DraftBody {
  name: string;
  roles: Array<{
    ref: string;
    id: number | null;
    name?: string;
    description?: string;
    basedOn?: string;
    access: BodyLine[];
    remove?: string[];
  }>;
  keys: Array<{
    ref: string;
    id?: number;
    name?: string;
    role: string;
    contactId?: number;
  }>;
  limits: Array<{ role: string; calls: number; per: string }>;
  data: Array<{
    role: string;
    service: string;
    table: string;
    column: string;
    gets: ColumnGets;
    why?: string;
    /** AI sessions of the role get it so, too. */
    ai?: true;
  }>;
  /** Whom it is meant for; everybody else it changes is named by the check. */
  for?: string[];
}

export interface Known {
  /** Tables of an API, in its order. */
  tables(api: string): readonly string[];
  /** Null: no scan has read them, or this server covers nothing. */
  columns(api: string, table: string): readonly DraftColumn[] | null;
  /** What the server says of the columns of a table that somebody reads
   *  already; null while it was not asked. */
  said?(
    caller: DraftCaller,
    api: string,
    table: string
  ): readonly SaidColumn[] | null;
}

export const columnPlace = (
  api: string,
  table: string,
  column: string
): string => `${placeOf(api, table)}.${column}`;

/** What somebody chose for a column of this caller; null: nobody did. */
export function chosenWay(
  { columns, only }: Pick<DraftCaller, 'columns' | 'only'>,
  api: string,
  table: string,
  { name, stands }: Pick<DraftColumn, 'name' | 'stands'>
): Way | null {
  const own = columns[columnPlace(api, table, name)];
  if (own) return own;
  const named = only[placeOf(api, table)];
  if (!named) return null;
  if (!named.includes(name)) return 'nothing';
  // Asked for by name, and nobody has said that it is personal.
  return stands === 'decide' ? 'stored' : null;
}

/** APIs that a draft says something about for a caller: their rights, or only
 *  how some columns arrive. */
export const apisIn = ({
  touched,
  columns,
  only,
}: Pick<DraftCaller, 'touched' | 'columns' | 'only'>): string[] => [
  ...new Set([
    ...touched,
    // No name of an API has a dot in it.
    ...[...Object.keys(columns), ...Object.keys(only)].map(
      place => place.split('.')[0]
    ),
  ]),
];

/** Whether somebody chose anything about the columns of a table. */
export const choosesIn = (
  { columns, only }: Pick<DraftCaller, 'columns' | 'only'>,
  place: string
): boolean =>
  place in only || Object.keys(columns).some(id => id.startsWith(`${place}.`));

/** What a column arrives as in a draft. */
export interface DraftGets {
  column: DraftColumn;
  gets: ColumnGets;
  way: Way;
  /** What the server says of it. */
  choice: ColumnChoice;
  /** Held back, and nobody said so. */
  waits: boolean;
}

/** What the columns of a table arrive as, but for those that come as they are
 *  stored by themselves. `had`: somebody reads the table already, and a draft
 *  says something only about the columns that were chosen. */
export function columnsFor(
  caller: DraftCaller,
  api: string,
  table: string,
  { columns, said }: Known,
  had = false
): DraftGets[] {
  const now = said?.(caller, api, table);
  return (columns(api, table) ?? []).flatMap(column => {
    const chosen = chosenWay(caller, api, table, column);
    if (!chosen && (had || column.stands === 'plain')) return [];
    const choices = choicesOf(
      column,
      now?.find(one => one.column === column.name)
    );
    const as =
      (chosen && getsFor(chosen, choices)) ?? presetOf(column, choices);
    const choice = choiceOf({ gets: as, choices });
    return [
      {
        column,
        gets: as,
        way: wayOf(choice),
        choice,
        waits: as === 'held' && !chosen,
      },
    ];
  });
}

export const roleRef = (caller: DraftCaller): string => `r${caller.ref}`;
export const keyRef = (caller: DraftCaller): string => `k${caller.ref}`;

/** The draft as the server checks and applies it. `had`: tables that somebody
 *  could read before. */
export function bodyOf(
  callers: readonly DraftCaller[],
  known: Known,
  had: (caller: DraftCaller, api: string, table: string) => boolean,
  contactId?: number
): DraftBody {
  const body: DraftBody = {
    name: callers.map(({ name }) => name).join(', '),
    roles: [],
    keys: [],
    limits: [],
    data: [],
  };
  const meant = callers.flatMap(
    ({ existing, moves }) => existing?.caller ?? (moves ? `key:${moves}` : [])
  );
  if (meant.length) body.for = meant;
  for (const caller of callers) {
    const role = roleRef(caller);
    const { existing } = caller;
    body.roles.push({
      ref: role,
      id: existing?.role ?? null,
      ...(existing
        ? { basedOn: existing.rights }
        : {
            name: caller.roleName ?? caller.name.trim(),
            ...(caller.about && { description: caller.about }),
          }),
      access: caller.touched.flatMap(api =>
        linesFor(api, caller.access[api], caller.kind === 'agent')
      ),
      ...(existing && {
        remove: caller.touched.filter(
          api => !linesFor(api, caller.access[api]).length
        ),
      }),
    });
    if (!existing) {
      body.keys.push({
        ref: keyRef(caller),
        ...(caller.moves
          ? { id: caller.moves }
          : { name: caller.name.trim(), ...(contactId && { contactId }) }),
        role,
      });
    }
    const { limit, hadLimit } = caller;
    if (
      limit &&
      (limit.rate !== hadLimit?.rate || limit.period !== hadLimit?.period)
    ) {
      body.limits.push({ role, calls: limit.rate, per: limit.period });
    }
    for (const { rate, period } of caller.also ?? []) {
      if (period !== limit?.period) {
        body.limits.push({ role, calls: rate, per: period });
      }
    }
    for (const api of apisIn(caller)) {
      const access = caller.access[api];
      if (!access || access.whole) continue;
      for (const table of tablesOf(access, known.tables(api), 'read')) {
        const why = caller.real[placeOf(api, table)]?.trim();
        for (const { column, gets: as } of columnsFor(
          caller,
          api,
          table,
          known,
          had(caller, api, table)
        )) {
          body.data.push({
            role,
            service: api,
            table,
            column: column.name,
            gets: as,
            ...(why &&
              as === 'real' &&
              column.stands === 'personal' && { why }),
            ...(caller.kind === 'agent' && { ai: true }),
          });
        }
      }
    }
  }
  return body;
}

/** Tables, or null for an API without them, that somebody gets otherwise than
 *  before. */
export function changedIn(
  { access, before }: Pick<DraftCaller, 'access' | 'before'>,
  api: string,
  tables: readonly string[]
): Array<string | null> {
  const now = access[api];
  const was = before[api];
  const inShort = (one: ApiAccess | undefined, table: string | null) =>
    JSON.stringify([
      lettersOf(gets(one, table)),
      table === null ? [] : (one?.tables[table]?.filters ?? []),
    ]);
  const places: Array<string | null> =
    now?.whole || was?.whole ? [null] : [...tables];
  return places.filter(table => inShort(now, table) !== inShort(was, table));
}

const procedureOf = (line: RoleLine): string | null =>
  /^_proc\/(.+)$/i.exec(plain(line.component))?.[1] ?? null;

/** Whether apps may call a procedure: a line about just this one has the say,
 *  else all that fit it. */
export function calls(access: ApiAccess | undefined, name: string): boolean {
  const own = name.toLowerCase();
  const all = (access?.rest ?? []).filter(isForApps).flatMap(line => {
    const of = procedureOf(line)?.toLowerCase();
    return of ? [{ of, mask: line.verbMask }] : [];
  });
  const exact = all.filter(({ of }) => of === own);
  const fits = exact.length
    ? exact
    : all.filter(
        ({ of }) => of.endsWith('*') && `${own}/`.startsWith(of.slice(0, -1))
      );
  return fits.some(({ mask }) => !!(mask & VERB.POST));
}

/** Lets it call one procedure, or takes that back. */
export function withCall(
  access: ApiAccess,
  api: string,
  name: string,
  may: boolean
): ApiAccess {
  const own = name.toLowerCase();
  const rest = access.rest.filter(
    line => !isForApps(line) || procedureOf(line)?.toLowerCase() !== own
  );
  const without = { ...access, rest };
  if (calls(without, name) === may) return without;
  const line: RoleLine = {
    service: api,
    component: `_proc/${name}`,
    // The server runs it for both; none of them takes back a wider line.
    verbMask: may ? VERB.GET | VERB.POST : 0,
    requestorMask: API_AND_SCRIPTS,
    filters: [],
    filterOp: 'AND',
  };
  return { ...access, rest: [...rest, line] };
}

/** Some line lets apps call a procedure. */
export const callsAny = (access: ApiAccess | undefined): boolean =>
  !!access?.rest.some(
    line =>
      isForApps(line) &&
      procedureOf(line) !== null &&
      !!(line.verbMask & VERB.POST)
  );

/** Procedures it may call now and could not before, and the other way round. */
export function callsChanged(
  { access, before }: Pick<DraftCaller, 'access' | 'before'>,
  api: string,
  names: readonly string[]
): { more: string[]; less: string[] } {
  // Before the list is there, the lines name those that were pressed.
  const all = [
    ...new Set([
      ...names,
      ...[...(access[api]?.rest ?? []), ...(before[api]?.rest ?? [])].flatMap(
        line => {
          const name = procedureOf(line);
          return name && !name.includes('*') ? [name] : [];
        }
      ),
    ]),
  ];
  const now = (name: string) => calls(access[api], name);
  const was = (name: string) => calls(before[api], name);
  return {
    more: all.filter(name => now(name) && !was(name)),
    less: all.filter(name => was(name) && !now(name)),
  };
}

/** Names somebody has still to give before a draft can be made live. */
/** APIs to show for a caller: of one that exists, also what it has today. */
export const apisOf = ({ existing, access, touched }: DraftCaller): string[] =>
  existing ? [...new Set([...touched, ...Object.keys(access)])] : touched;

export const isComplete = (caller: DraftCaller): boolean =>
  !!caller.name.trim() && getsSomething(caller);

export const getsSomething = (caller: DraftCaller): boolean =>
  Object.values(caller.access).some(
    access =>
      !!access.every?.length ||
      !!access.whole?.length ||
      callsAny(access) ||
      Object.values(access.tables).some(({ verbs }) => verbs.length)
  );
