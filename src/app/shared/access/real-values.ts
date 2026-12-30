/** Who gets personal data as it is stored, as the server says it. */

import type { Got } from './what-arrives';
import type { FormatChange, Watched } from '../rehearsal/rehearsal.types';

export type Values = 'masked' | 'real';
/** `held`: nothing of it, until somebody has decided what it is. */
export type Gets = Values | 'held' | 'refused';
export type CallerKind =
  | 'key'
  | 'agent'
  | 'agent_as_admin'
  | 'admins'
  | 'person';

/** A column with personal data, as one caller gets it. */
export interface ReadColumn {
  name: string;
  class: string | null;
  gets: Gets;
  /** Null where the value is not masked. */
  format: string | null;
  /** Missing: not known. */
  example?: string | null;
  /** Not what the caller gets in general. */
  exception?: boolean;
  /** Nobody has decided whether it is personal. */
  waits?: boolean;
}

/** A column by its place. */
export interface ColumnRef {
  service: string;
  table: string;
  column: string;
}

/** On which side of the switch that is; null: it cannot read it. */
export const sideOfGets = (gets?: Gets): Values | null =>
  gets === undefined || gets === 'refused'
    ? null
    : gets === 'real'
      ? 'real'
      : 'masked';

export const columnId = ({ service, table, column }: ColumnRef): string =>
  `${service}.${table}.${column}`;

/** A column that a caller gets otherwise than the rest. */
export interface ColumnException extends ColumnRef {
  class: string | null;
  values: Values;
  /** Masked only because it links to a masked key of another table. */
  forLink: boolean;
}

/** A table with personal data that a caller can read. */
export interface ReadTable {
  service: string;
  table: string;
  columns: ReadColumn[];
}

/** Everybody who reads data: a key, one way into an agent, the admins. */
export interface ValuesCaller {
  kind: CallerKind;
  id: string;
  name: string;
  roleId: number | null;
  role: string | null;
  active: boolean;
  via: string | null;
  values: Values;
  /** Real values, but the strictest classes stay masked. */
  exceptRestricted: boolean;
  /** Something is set for this caller, not only for new keys. */
  own: boolean;
  people: string[];
  createdBy: string | null;
  /** Admins who get real values while the others do not; null: all the same. */
  peopleReal: Array<{ name: string; until: string | null }> | null;
  reads: ReadTable[];
  /** Missing on servers that know callers only as a whole. */
  exceptions?: ColumnException[];
  lastReadAt: string | null;
  /** Columns that are probably personal and wait for a decision, which it gets
   *  as stored. Some of them are not in `reads`: the scan found nothing there,
   *  and something beside it says otherwise. */
  waiting?: ColumnRef[];
  /** Its last test from these pages; missing where a server leaves tests in
   *  the other one. */
  lastTestAt?: string | null;
  /** Everybody whose values change together with these. */
  sharedWith: string[];
  /** This server cannot change it for this caller alone. */
  fixed?: boolean;
}

export interface RealValues {
  /** False where nothing masks: everybody gets what is stored. */
  present: boolean;
  newKeys: Values;
  scripts: Values;
  callers: ValuesCaller[];
  version: string;
  /** Roles that somebody has set something for, whoever uses them; null when
   *  that could not be read. */
  setRoles: number[] | null;
  /** The server lists and changes callers itself. */
  byCaller: boolean;
  /** Answers of tools name the fields that came masked. */
  toolsSay: boolean;
  /** It can change what a single key gets. */
  canSet: boolean;
  /** This person may give real values. */
  canGrant: boolean;
  /** It sets single columns, and says before what a change does. */
  byColumn?: boolean;
  /** It keeps an answer for one caller where nobody has decided what a column
   *  is, and can hold one back from this caller alone. */
  decides?: boolean;
  /** It can mask one column for new keys and scripts as well. */
  columnNewKeys?: boolean;
  /** What new keys and scripts get otherwise than in general. */
  newKeysColumns?: Array<ColumnRef & { values: Values }>;
  /** What new keys and AI signed in as an admin should get is still to be
   *  said by somebody. */
  ask?: boolean;
  /** What everybody with a role gets of the columns that somebody has looked
   *  at, also while nobody uses the role: `api.table`, and there by name.
   *  Missing: not known. */
  ofRole?: (role: number) => ReadonlyMap<string, ReadonlyMap<string, Got>>;
}

/** Sent back as it came, it undoes a change. */
export type Previous = Record<string, unknown>;

/** What happens to keys of other tables that name the same record. */
export type Links = Values | 'keep';

/** Null: as the caller gets it in general again. */
export type ColumnValues = ColumnRef & {
  values: Values | null;
  /** Masked in a form of its own for this caller, where the server can. */
  format?: string;
};

export interface ValuesChange {
  kind: CallerKind;
  id: string;
  /** Only left out where single columns are named. */
  values?: Values;
  columns?: ColumnValues[];
  links?: Links;
}

/** Everything one request can change, all of it or nothing. */
export interface ValuesRequest {
  changes?: ValuesChange[];
  /** One column for everybody who can read it now; `newKeys`: masked for
   *  keys made later and for scripts too. */
  column?: ColumnValues & { newKeys?: true };
  /** Only for keys made later and for scripts. */
  newKeysColumns?: Array<ColumnRef & { values: Values }>;
  links?: Links;
  newKeys?: Values;
  /** Somebody has seen the question, whatever the answer was. */
  defaultsAnswered?: boolean;
  /** All columns of the callers were gone through, so those left real are
   *  meant to be. Not sent. */
  seenAll?: boolean;
  /** Forms of masked columns, for everybody who gets them masked. Saved
   *  before the values. */
  formats?: FormatChange[];
  /** Whose calls to look at afterwards. Not sent. */
  watch?: Watched;
  version?: string;
}

/** Something on the server that reads personal data by itself. */
export interface ScriptUse {
  kind: string;
  id: number | string;
  name: string;
  /** False: what it reads cannot be told from its text. */
  known: boolean;
  tables: Array<{ service: string; table: string }>;
}

export interface ValuesChanged {
  now: RealValues;
  alsoChanged: Array<{
    kind: CallerKind;
    id: string;
    name: string;
    values: Values;
  }>;
  /** Null when nothing changed. */
  previous: Previous | null;
  /** Whose calls say whether it came true. */
  watched?: Watched | null;
}

/** Whom a question is about. */
export type Who =
  | { key: number }
  | { agent: string }
  | { role: number; ai?: boolean }
  | { person: number; role: number }
  | { admin: string | null; ai?: boolean };

/** What masking knows about a column. */
export interface Classified {
  name: string;
  tier?: string | null;
  /** Null or empty while nobody decided; missing where it was not read. */
  class?: string | null;
  /** Nothing but the name says so: no scan has seen it. */
  byName?: boolean;
  /** Nobody has decided whether it is personal. */
  waits?: boolean;
}

/** How the personal data of a table reaches someone. `none`: it has none.
 *  `check`: only columns nobody has decided about come as stored; `undecided`:
 *  the same, and there are no others. */
export type Sight =
  | 'none'
  | 'clear'
  | 'partly'
  | 'check'
  | 'undecided'
  | 'masked'
  | 'unknown';

export const NOTHING_MASKS: RealValues = {
  present: false,
  newKeys: 'real',
  scripts: 'real',
  callers: [],
  version: '',
  setRoles: [],
  byCaller: false,
  toolsSay: false,
  canSet: false,
  canGrant: false,
};

type Rule = Pick<ValuesCaller, 'values' | 'exceptRestricted'>;
const rule = (values: Values): Rule => ({ values, exceptRestricted: false });

const is = (c: ValuesCaller, kind: CallerKind, id: string | number) =>
  c.kind === kind && c.id === `${id}`;

/** The entry of the list that answers for somebody. */
export function callerOf(
  { callers }: RealValues,
  who: Who
): ValuesCaller | null {
  const found = (test: (c: ValuesCaller) => boolean) =>
    callers.find(test) ?? null;
  if ('key' in who) return found(c => is(c, 'key', who.key));
  if ('agent' in who) return found(c => is(c, 'agent', who.agent));
  if ('admin' in who) {
    return found(c => c.kind === (who.ai ? 'agent_as_admin' : 'admins'));
  }
  if ('person' in who) {
    return found(c => is(c, 'person', `${who.person}:${who.role}`));
  }
  // Values are set per role, so anybody with it answers for the others.
  return found(
    c =>
      c.roleId === who.role &&
      (who.ai ? c.kind === 'agent' : c.kind === 'key' || c.kind === 'person')
  );
}

/** What somebody gets, also of tables they cannot read yet. Null: the server
 *  has no answer for them. */
export function ruleFor(values: RealValues, who: Who): Rule | null {
  if (!values.present) return rule('real');
  const caller = callerOf(values, who);
  if (caller) {
    const granted =
      'admin' in who &&
      caller.peopleReal?.some(({ name }) => name === who.admin);
    return granted ? rule('real') : caller;
  }
  if (!('role' in who)) return null;
  if ('ai' in who && who.ai) {
    // An agent never gets more than the role behind it.
    const behind = ruleFor(values, { role: who.role });
    if (behind?.values === 'masked') return behind;
  }
  // Nothing is set for it, so it gets what new keys get.
  const { setRoles, newKeys } = values;
  return setRoles && !setRoles.includes(who.role) ? rule(newKeys) : null;
}

/** The server takes a column without a class for the strictest tier. */
const isStrictest = (column: Classified): boolean =>
  !column.tier ||
  column.tier === 'restricted' ||
  column.class === null ||
  column.class === '';

const byRule = (caller: Rule, column: Classified): Values =>
  caller.values === 'real' && caller.exceptRestricted && isStrictest(column)
    ? 'masked'
    : caller.values;

/** What the rules say of a role; null for everybody else. */
export const rulesOf = (values: RealValues, who: Who) =>
  'role' in who && !('person' in who) && who.role
    ? (values.ofRole?.(who.role) ?? null)
    : null;

/** What somebody gets of columns, by name. A column that is missing in the
 *  answer has no answer. */
export function columnsFor(
  values: RealValues | null,
  who: Who,
  service: string,
  table: string,
  columns: Classified[]
): Map<string, Values> {
  const out = new Map<string, Values>();
  if (!values) return out;
  const caller = ruleFor(values, who);
  const listed = callerOf(values, who);
  // No caller stands for a role without one; the rules know it all the same.
  const role = listed ? null : rulesOf(values, who)?.get(`${service}.${table}`);
  const read = listed?.reads.find(
    r => r.service === service && r.table === table
  );
  const granted = 'admin' in who && !!caller && caller !== listed;
  // Masked for administrators holds for those with a grant as well.
  const masked = (name: string) =>
    !!listed?.exceptions?.some(
      e =>
        e.service === service &&
        e.table === table &&
        e.column === name &&
        e.values === 'masked'
    );
  for (const column of columns) {
    const known = role?.get(column.name);
    if (known) out.set(column.name, known.way === 'stored' ? 'real' : 'masked');
    if (known || !caller) continue;
    // What masking does with a column no scan has seen is not known.
    if (column.byName) {
      if (caller.values === 'real' && !caller.exceptRestricted) {
        out.set(column.name, 'real');
      }
      continue;
    }
    const said = granted
      ? undefined
      : read?.columns.find(c => c.name === column.name)?.gets;
    out.set(
      column.name,
      sideOfGets(said) ??
        (granted && masked(column.name) ? 'masked' : byRule(caller, column))
    );
  }
  return out;
}

/** Whether personal data comes masked for somebody: all of it, none of it,
 *  or neither is known (null). */
export function maskedFor(values: RealValues | null, who: Who): boolean | null {
  const caller = values && ruleFor(values, who);
  if (!caller) return null;
  if (callerOf(values, who)?.exceptions?.length) return null;
  if (caller.values === 'masked') return true;
  return caller.exceptRestricted ? null : false;
}

/** Names in a row; some have a comma of their own. */
export const inRow = (names: string[]): string =>
  names.join(names.some(name => name.includes(',')) ? '; ' : ', ');

/** Working callers that can read personal data. */
export const readersOf = (values: RealValues): ValuesCaller[] =>
  values.callers.filter(c => c.active && c.reads.length > 0);

/** The same callers with nothing but these columns: "api.table.column". */
export const onlyColumns = (
  values: RealValues,
  ids: ReadonlySet<string>
): RealValues => ({
  ...values,
  callers: values.callers.map(caller => ({
    ...caller,
    reads: caller.reads
      .map(({ service, table, columns }) => ({
        service,
        table,
        columns: columns.filter(({ name }) =>
          ids.has(columnId({ service, table, column: name }))
        ),
      }))
      .filter(({ columns }) => columns.length),
  })),
});

/**
 * Who else a change of this caller changes, or, without one, who else of them
 * gets the same now, column by column. AI agents stay as they are when a key
 * gets real values.
 */
export function movesWith(
  { callers }: RealValues,
  caller: ValuesCaller,
  to?: Values
): string[] {
  const but = ({ exceptions, values }: ValuesCaller) =>
    exceptions
      ?.filter(e => e.values !== values && !e.forLink)
      .map(({ column }) => column)
      .sort()
      .join() ?? '';
  return caller.sharedWith.filter(name =>
    callers.some(
      other =>
        other.name === name &&
        other.values === caller.values &&
        (!!to || but(other) === but(caller)) &&
        !(to === 'real' && caller.values !== to && other.kind === 'agent')
    )
  );
}
