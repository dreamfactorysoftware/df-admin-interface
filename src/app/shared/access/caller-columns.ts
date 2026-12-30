/** The columns of a table as one caller gets them: each comes as stored,
 *  covered or not at all. A choice is for this caller only; it never says what
 *  a column is, and it changes nobody else. */

import type { ScannedValue } from './one-record';
import { Arrives, Way, arrivesAs, wayOf } from './what-arrives';

/** What a server is told: `real`, `covered`, `held` or `format:null`. `held`
 *  waits for a decision, `format:nothing` is one. */
export type ColumnGets = 'real' | 'covered' | 'held' | `format:${string}`;

export interface ColumnChoice {
  gets: ColumnGets;
  /** The form it comes in; null as it is stored. */
  format: string | null;
  /** Made up by the server, never a value of the table. Missing: not known. */
  example?: string | null;
}

/** `decide`: nobody has said whether it is personal. */
export type Stands = 'personal' | 'decide' | 'plain';

/** A column as a scan has read it. */
export interface TableColumn {
  id: string;
  name: string;
  kind: string | null;
  stands: Stands;
  /** The form that everybody gets it in who has none of their own. */
  format?: string | null;
  /** What each form makes of an example. */
  formats?: ReadonlyArray<{ format: string; example: string | null }>;
  /** What the scan takes it for, in words. */
  why?: string;
  /** Somebody decided for everybody that it is not personal. */
  settled?: boolean;
  /** Held back it comes as another number, not as nothing. */
  number?: true;
  /** It holds the key of a record there. */
  leadsTo?: { table: string; column: string };
}

/** "customers.id", also behind the name of a schema. */
function placeIn(ref: string | undefined): TableColumn['leadsTo'] {
  const at = ref?.lastIndexOf('.') ?? -1;
  return ref && at > 0
    ? { table: ref.slice(0, at), column: ref.slice(at + 1) }
    : undefined;
}

/** What the server says of a column for one role (`data.columns` of a check). */
export interface SaidColumn {
  role: string;
  service: string;
  table: string;
  column: string;
  id: string;
  class: string | null;
  undecided: boolean;
  why: { code: string; what: string | null; text: string } | null;
  /** What it gets today; null: it could not read the table. */
  now: ColumnGets | null;
  gets: ColumnGets;
  /** Somebody answered for this role. */
  decided: boolean;
  choices: ColumnChoice[];
  /** Holds it back on purpose, so that it waits for nobody. Null or missing:
   *  `choices` has it, or this server cannot keep that. */
  nothing?: ColumnChoice | null;
}

/** How a personal column that is added later would come to one role, as the
 *  server says it (`data.later` of a check). It goes by everything the role
 *  reads, not by one table. */
export interface SaidLater {
  role: string;
  gets: 'covered' | 'real';
  /** A personal column that comes as stored already. */
  like: { service: string; table: string; column: string } | null;
}

/** One line of the list. */
export interface CallerColumn {
  id: string;
  name: string;
  kind: string | null;
  undecided: boolean;
  why: string;
  choices: readonly ColumnChoice[];
  /** What it gets with what is chosen. */
  gets: ColumnGets;
  /** What it gets today; null: it cannot read it yet. */
  now: ColumnGets | null;
  /** A value to show where nothing personal is known of it. */
  value?: string;
  /** Somebody chose it for this caller, here or before. */
  chosen: boolean;
  /** It was decided for this caller before. */
  decided?: boolean;
  /** The tables that one line answers for; missing: the table of the list. */
  at?: readonly ColumnAt[];
}

/** Where a column is. */
export interface ColumnAt {
  api: string;
  table: string;
  column: string;
}

/** A table that a caller reads, with its columns. */
export interface ColumnsAt {
  api: string;
  table: string;
  columns: readonly CallerColumn[];
}

export function standsOf(column: ScannedValue): Stands {
  const { stands } = column as { stands?: string };
  if (stands === 'personal' || stands === 'decide') return stands;
  if (stands) return 'plain';
  return column.verdict === 'masked'
    ? 'personal'
    : column.verdict === 'review'
      ? 'decide'
      : 'plain';
}

export function tableColumn(
  column: ScannedValue,
  api: string,
  table: string
): TableColumn {
  const { source, key } = column as {
    source?: string;
    key?: { kind?: string; ref?: string } | null;
  };
  const leadsTo = key?.kind === 'foreign' ? placeIn(key.ref) : undefined;
  return {
    id: column.id ?? `${api}.${table}.${column.column}`,
    name: column.column,
    kind: column.class ?? null,
    stands: standsOf(column),
    format: column.format ?? null,
    formats: column.formats,
    ...(column.why && { why: column.why.text }),
    ...(column.verdict === 'clear' && source === 'admin' && { settled: true }),
    ...(leadsTo && { leadsTo }),
  };
}

/** What can be chosen for a column. The server knows best; before it has
 *  answered, the scan says the same. */
export function choicesOf(
  { stands, kind, format = null, formats = [], settled, number }: TableColumn,
  said?: Pick<SaidColumn, 'choices' | 'nothing'>
): ColumnChoice[] {
  if (said?.choices.length) {
    const { choices, nothing } = said;
    if (!nothing) return choices;
    // `held` stays in the list for whoever gets it without a choice.
    const held = (one: ColumnChoice) => one.gets === 'held';
    return [
      ...choices.filter(one => !held(one)),
      nothing,
      ...choices.filter(held),
    ];
  }
  const out: ColumnChoice[] = [{ gets: 'real', format: null, example: null }];
  const as = (one: string | null) =>
    formats.find(known => known.format === one)?.example;
  if (stands !== 'plain' && kind) {
    out.push({ gets: 'covered', format, example: as(format) });
  }
  if (stands !== 'personal') {
    const held = number ? 'number' : 'held';
    if (!settled) out.push({ gets: 'held', format: held, example: null });
    return out;
  }
  const none = ['null', 'redact'].find(
    one => one !== format && formats.some(known => known.format === one)
  );
  if (none) {
    out.push({ gets: `format:${none}`, format: none, example: as(none) });
  }
  return out;
}

/** The choice that somebody means. A column without a kind comes in one way
 *  only when it is not given: another number for a key, else nothing. Null:
 *  this column cannot come so. */
export function getsFor(
  way: Way,
  choices: readonly ColumnChoice[]
): ColumnGets | null {
  const of = (one: Way) =>
    choices.find(choice => wayOf(choice) === one)?.gets ?? null;
  return (
    of(way) ??
    (way === 'stored' ? null : of(way === 'covered' ? 'nothing' : 'covered'))
  );
}

/** What somebody new gets of a column that nobody chose anything for: personal
 *  data covered, and what is undecided is held back. */
export function presetOf(
  { stands }: Pick<TableColumn, 'stands'>,
  choices: readonly ColumnChoice[]
): ColumnGets {
  const held =
    stands === 'decide' && choices.find(({ gets }) => gets === 'held');
  return held
    ? held.gets
    : (stands !== 'plain' &&
        getsFor(stands === 'personal' ? 'covered' : 'nothing', choices)) ||
        'real';
}

/** What the server says of the choice that is made. */
export const choiceOf = ({
  gets,
  choices,
}: Pick<CallerColumn, 'gets' | 'choices'>): ColumnChoice =>
  choices.find(one => one.gets === gets) ?? { gets, format: null };

/** What arrives of a column as the server has it for one role. */
export const saidOf = ({ gets, choices, nothing }: SaidColumn): ColumnChoice =>
  choiceOf({ gets, choices: nothing ? [...choices, nothing] : choices });

/** The three that can be told apart for this column, in their order. */
export const waysOf = (choices: readonly ColumnChoice[]): Way[] =>
  (['stored', 'covered', 'nothing'] as const).filter(way =>
    choices.some(choice => wayOf(choice) === way)
  );

/** What will arrive of a column with what is chosen. */
export function arrivesIn(column: CallerColumn): Arrives {
  const { value, undecided, chosen } = column;
  const choice = choiceOf(column);
  if (wayOf(choice) === 'stored') {
    return value === undefined
      ? arrivesAs(choice)
      : { as: 'text', text: value };
  }
  const { waits: _waits, ...arrives } = arrivesAs(choice);
  return undecided && !chosen
    ? { ...arrives, waits: true }
    : (arrives as Arrives);
}

/** In the order in which they are asked: undecided, personal, then the others
 *  that somebody chose something for. The rest comes as it is stored. */
export function inOrder(columns: readonly CallerColumn[]): {
  asked: CallerColumn[];
  rest: CallerColumn[];
} {
  const plain = columns.filter(({ undecided, kind }) => !undecided && !kind);
  const other = (one: CallerColumn) => one.gets !== 'real' || one.chosen;
  return {
    asked: [
      ...columns.filter(({ undecided }) => undecided),
      ...columns.filter(({ undecided, kind }) => !undecided && kind),
      ...plain.filter(other),
    ],
    rest: plain.filter(one => !other(one)),
  };
}

/** The columns of the first table, and in front of them what is undecided for
 *  the caller in any of them. An id that several tables hold is one line that
 *  answers for all; `id` alone is a number of its own in every table. */
export function withOpen([
  here,
  ...others
]: readonly ColumnsAt[]): CallerColumn[] {
  const asks = (one: CallerColumn) => one.undecided && !one.decided;
  const lines = new Map<string, Array<{ at: ColumnAt; one: CallerColumn }>>();
  for (const { api, table, columns } of [here, ...others]) {
    for (const one of columns.filter(asks)) {
      const at = { api, table, column: one.name };
      // Only what can be answered with the same choices is one question.
      const key =
        one.name.toLowerCase() === 'id'
          ? `${api}.${table}`
          : [one.name, ...waysOf(one.choices)].join(' ');
      const line = lines.get(key);
      if (line) line.push({ at, one });
      else lines.set(key, [{ at, one }]);
    }
  }
  const taken = new Set(
    here.columns.filter(one => !asks(one)).map(({ name }) => name)
  );
  const open = [...lines.values()].map(line => {
    const [{ at, one }] = line;
    const same = line.every(
      other => other.one.gets === one.gets && other.one.now === one.now
    );
    const elsewhere = at.api !== here.api || at.table !== here.table;
    const name =
      taken.has(one.name) || (elsewhere && one.name.toLowerCase() === 'id')
        ? `${at.table}.${one.name}`
        : one.name;
    taken.add(name);
    return {
      ...one,
      name,
      chosen: same && line.every(other => other.one.chosen),
      ...((line.length > 1 || elsewhere) && { at: line.map(l => l.at) }),
    };
  });
  return [...open, ...here.columns.filter(one => !asks(one))];
}

/** Where the lines of these names are answered. */
export const placesIn = (
  columns: readonly CallerColumn[],
  names: readonly string[],
  here: Omit<ColumnAt, 'column'>
): ColumnAt[] =>
  columns
    .filter(({ name }) => names.includes(name))
    .flatMap(({ name, at }) => at ?? [{ ...here, column: name }]);

/** Personal data that somebody is about to get as stored, who did not before:
 *  this wants a reason. */
export const givesPersonal = ({
  kind,
  undecided,
  gets,
  now,
}: CallerColumn): boolean =>
  !!kind && !undecided && gets === 'real' && now !== 'real';

/** Somebody who gets something different although nobody meant them. */
export interface Other {
  caller: string;
  name: string;
  tables: Array<{
    service: string;
    table: string | null;
    /** What it is where it is no table: `_proc/close_month`. */
    component?: string;
    was: string;
    is: string;
  }>;
  columns: Array<{
    service: string;
    table: string;
    column: string;
    was: string;
    is: string;
  }>;
}

/** The list of one caller: what a scan knows of the table, what the server says
 *  of this caller, and what somebody chose. `said` null: it is new here. */
export function listOf(
  columns: readonly TableColumn[],
  said: readonly SaidColumn[] | null,
  chosen: (column: TableColumn) => Way | null,
  valueOf: (name: string) => string | undefined = () => undefined,
  /** Where the server says what can be chosen of a table that is new here. */
  offered: readonly SaidColumn[] | null = said
): CallerColumn[] {
  const known = new Set(columns.map(({ name }) => name));
  const missing = (said ?? [])
    .filter(({ column }) => !known.has(column))
    .map(
      (one): TableColumn => ({
        id: one.id,
        name: one.column,
        kind: one.class,
        stands: one.undecided ? 'decide' : one.class ? 'personal' : 'plain',
      })
    );
  return [...columns, ...missing].map(column => {
    const own = said?.find(one => one.column === column.name);
    const offer = own ?? offered?.find(one => one.column === column.name);
    const undecided = own?.undecided ?? column.stands === 'decide';
    const personal = !undecided && column.stands !== 'plain';
    const choices = choicesOf(column, offer);
    const way = chosen(column);
    const now = said ? (own?.now ?? own?.gets ?? 'real') : null;
    return {
      id: column.id,
      name: column.name,
      kind: personal ? (own?.class ?? column.kind) : null,
      undecided,
      why:
        offer?.why?.text ?? (personal || undecided ? (column.why ?? '') : ''),
      choices,
      gets: (way && getsFor(way, choices)) ?? now ?? presetOf(column, choices),
      now,
      ...(!personal && !undecided && { value: valueOf(column.name) }),
      chosen: !!way || !!own?.decided,
      ...(own?.decided && { decided: true }),
    };
  });
}
