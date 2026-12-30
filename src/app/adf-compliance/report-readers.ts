import { ReaderSources, Sight } from '../adf-data-explorer/table-readers';
import { whoReadsIn } from '../shared/access/who-reads.service';
import { groupOf, uncheckedWhy } from '../adf-data-masking/column-state';
import { MaskedColumn } from '../adf-data-masking/data-masking.types';
import { PersonalColumn } from '../adf-data-masking/masking-impact';
import { VERB, tableVerbs } from '../shared/access/access-rule';
import {
  ColumnRef,
  ValuesCaller,
  columnId,
  readersOf,
} from '../shared/access/real-values';
import { stateOf } from '../shared/access/values-state';
import { realOf } from '../shared/decisions/decisions.logic';

export type ReportKind = 'key' | 'agent' | 'person' | 'admin';

/** Somebody who can read personal data, over all tables. */
export interface ReportReader {
  id: string;
  kind: ReportKind;
  name: string;
  role: string | null;
  /** Who uses it. */
  people: string[];
  /** Who made it, where nobody is known to use it. */
  createdBy: string | null;
  /** Admins who get real values while the others do not. */
  real: string[];
  sight: Sight;
  /** Some of its tables only in part. */
  someRows: boolean;
  columns: PersonalColumn[];
  /** Columns it gets as stored, because nobody has decided about them. */
  waiting: ColumnRef[];
  /** Partly masked: the shorter of the two lists, and what these come as. */
  apart: { gets: 'real' | 'masked'; columns: PersonalColumn[] } | null;
}

export interface ReportReaders {
  list: ReportReader[];
  /** Groups that could not be read: the list is not complete then. */
  unread: ReportKind[];
  /** Works only together with somebody's session. */
  roleless: string[];
  /** Active people who have no role of their own, by name. */
  peopleWithoutRole: string[];
}

const KINDS: ReportKind[] = ['key', 'agent', 'person', 'admin'];
const KIND: Record<ValuesCaller['kind'], ReportKind> = {
  key: 'key',
  agent: 'agent',
  agent_as_admin: 'agent',
  person: 'person',
  admins: 'admin',
};

/** Numbers that name one person first, then by how strict their kind is. */
const FIRST = ['national_id', 'tax_id', 'passport_number', 'drivers_license'];
const TIERS = ['restricted', 'identity', 'quasi', 'free_text'];
function place({ class: kind, tier }: PersonalColumn): number {
  const first = FIRST.indexOf(kind ?? '');
  if (first >= 0) return first;
  const strict = TIERS.indexOf(tier ?? '');
  return FIRST.length + (strict < 0 ? TIERS.length : strict);
}
export const strictestFirst = (columns: PersonalColumn[]): PersonalColumn[] =>
  [...columns].sort(
    (a, b) =>
      place(a) - place(b) || (a.class ?? '').localeCompare(b.class ?? '')
  );

/** The tax number of a person can be the social security number. */
const GOVERNMENT = ['national_id', 'tax_id'];

/** The columns of each kind, the strictest kind first. Numbers that can be the
 *  same one are one kind. */
export function byKind(
  columns: PersonalColumn[]
): Array<{ kind: string | null; columns: PersonalColumn[] }> {
  const groups = new Map<string | null, PersonalColumn[]>();
  const both = GOVERNMENT.every(kind => columns.some(c => c.class === kind));
  for (const c of strictestFirst(columns)) {
    const kind =
      both && GOVERNMENT.includes(c.class ?? '') ? 'government' : c.class;
    groups.set(kind, [...(groups.get(kind) ?? []), c]);
  }
  return [...groups].map(([kind, columns]) => ({ kind, columns }));
}

/** Everybody who can read at least one of the columns, by name. Null: nobody
 *  could say who gets what. */
export function reportReaders(
  sources: ReaderSources,
  columns: PersonalColumn[],
  /** Only of this API. */
  service?: string
): ReportReaders | null {
  const { values } = sources;
  if (!values) return null;
  const known = new Map(columns.map(c => [c.id, c]));
  const list = readersOf(values).flatMap((c): ReportReader[] => {
    const all = c.reads.flatMap(({ service, table, columns }) =>
      columns
        .filter(({ gets, waits }) => gets !== 'refused' && !waits)
        .flatMap(({ name, gets }) => {
          const column = known.get(`${service}.${table}.${name}`);
          return column ? [{ column, gets }] : [];
        })
    );
    const waiting = stateOf(c, service).check;
    const open = new Set(waiting.map(columnId));
    const read = all.filter(({ column }) => !open.has(column.id));
    if (!read.length && !waiting.length) return [];
    const real = read.filter(({ gets }) => gets === 'real').length;
    // An agent that comes in with a key is used by whoever has the key.
    const [, key] = /:key:(\d+)$/.exec(c.id) ?? [];
    const behind =
      values.callers.find(k => k.kind === 'key' && k.id === key) ?? c;
    const people = c.people.length ? c.people : behind.people;
    return [
      {
        id: `${c.kind}:${c.id}`,
        kind: KIND[c.kind],
        name: c.name,
        role: c.role,
        people,
        createdBy: people.length ? null : (c.createdBy ?? behind.createdBy),
        real: real ? [] : (c.peopleReal ?? []).map(({ name }) => name),
        sight: real
          ? real === read.length
            ? 'clear'
            : 'partly'
          : waiting.length
            ? read.length
              ? 'check'
              : 'undecided'
            : 'masked',
        someRows: onlySome(sources, c),
        columns: read.map(({ column }) => column),
        apart: apartIn(read),
        waiting,
      },
    ];
  });
  const [any] = columns;
  const rest = any && whoReadsIn(sources)(any.service, any.table);
  const { keys, roles, people, admins, agents, servers } = sources;
  // A server that lists callers itself leaves nobody out.
  const missing: Record<ReportKind, boolean> = {
    key: !keys || !roles,
    agent: !agents || !servers || servers.some(s => s.exposes === null),
    person: !people || !roles,
    admin: !admins,
  };
  return {
    list: list.sort(
      (a, b) =>
        KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
        a.name.localeCompare(b.name)
    ),
    unread: values.byCaller ? [] : KINDS.filter(kind => missing[kind]),
    roleless: rest?.roleless ?? [],
    peopleWithoutRole: rest?.peopleWithoutRole ?? [],
  };
}

function apartIn(
  read: Array<{ column: PersonalColumn; gets: string }>
): ReportReader['apart'] {
  const real = read.filter(({ gets }) => gets === 'real');
  const masked = read.filter(({ gets }) => gets !== 'real');
  if (!real.length || !masked.length) return null;
  const [gets, few] =
    real.length <= masked.length
      ? (['real', real] as const)
      : (['masked', masked] as const);
  return { gets, columns: strictestFirst(few.map(({ column }) => column)) };
}

/** Its role shows it some of the tables only in part. */
function onlySome({ roles }: ReaderSources, c: ValuesCaller): boolean {
  const rows = roles?.find(({ id }) => id === c.roleId)?.rows ?? [];
  return rows.some(
    row =>
      row.filtered &&
      c.reads.some(
        ({ service, table }) => tableVerbs([row], service, table) & VERB.GET
      )
  );
}

/** Whom a line stands for: the admins, or whoever has the name. */
export const readerNames = (list: ReportReader[]): string[] => [
  ...new Set(
    list.flatMap(r =>
      r.kind === 'admin' && r.people.length ? r.people : [r.name]
    )
  ),
];

/** A column that a person marked as not sensitive. */
export interface ClearedColumn {
  id: string;
  service: string;
  table: string;
  column: string;
  by: string | null;
  at: string | null;
  /** Null where nobody gave one, or the server does not keep it. */
  reason: string | null;
  /** It is among the columns to check all the same. */
  open: boolean;
}

/** They stay unmasked on somebody's word, so they are listed by name. What
 *  came decided with made-up records is nobody's word. */
export function clearedByHand(columns: MaskedColumn[]): ClearedColumn[] {
  return columns
    .filter(c => c.verdict === 'clear' && c.source === 'admin' && !c.madeBy)
    .map(c => ({
      id: c.id,
      service: c.service,
      table: c.table,
      column: c.column,
      by: c.decidedBy ?? null,
      at: c.decidedAt ?? null,
      reason: c.reason || null,
      open: groupOf(c) === 'review',
    }));
}

export const clearedBySample = (columns: MaskedColumn[]): number =>
  columns.filter(c => c.verdict === 'clear' && !!c.madeBy).length;

export const uncheckedColumns = (columns: MaskedColumn[]) =>
  columns.filter(c => uncheckedWhy(c));

/** Who gets which of these columns as they are stored: those with the same
 *  ones together, whoever gets the most first. */
export function groupsOf(
  readers: ValuesCaller[],
  columns: PersonalColumn[]
): Array<{ columns: PersonalColumn[]; readers: ValuesCaller[] }> {
  const groups = new Map<
    string,
    { columns: PersonalColumn[]; readers: ValuesCaller[] }
  >();
  for (const reader of readers) {
    const real = new Set(realOf(reader));
    const got = columns.filter(one => real.has(columnId(one)));
    if (!got.length) continue;
    const id = got.map(columnId).join('|');
    const group = groups.get(id) ?? { columns: got, readers: [] };
    group.readers.push(reader);
    groups.set(id, group);
  }
  return [...groups.values()].sort(
    (a, b) => b.columns.length - a.columns.length
  );
}

/** Tables whose rows a reader may add or change, and delete. */
export interface ReaderChanges {
  way: string;
  name: string;
  role: string | null;
  /** "service.table"; the server names a limited number and counts all. */
  write: string[];
  delete: string[];
  writeTables: number;
  deleteTables: number;
}

/** What this line may change; null where the server does not say it. */
export function changesOf(
  list: ReaderChanges[],
  { kind, name, role, people }: ReportReader
): ReaderChanges | null {
  return (
    list.find(one =>
      kind === 'admin'
        ? one.way === 'admin' && people.includes(one.name)
        : one.way === kind && one.name === name && one.role === role
    ) ?? null
  );
}
