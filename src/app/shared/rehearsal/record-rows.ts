import {
  MaskFormat,
  tierOf,
} from 'src/app/adf-data-masking/data-masking.catalog';
import type { MaskedColumn } from 'src/app/adf-data-masking/data-masking.types';
import { MASK_GLYPH, isMaskedText } from 'src/app/adf-data-masking/mask-format';
import type { RecordColumn, Row } from '../access/one-record';
import {
  ColumnRef,
  Values,
  ValuesRequest,
  RealValues,
  columnId,
} from '../access/real-values';
import { firstNames } from '../access/sharing';
import { arrivesAs, wayOf } from '../access/what-arrives';
import { parseDfDate } from '../utilities/access-usage';
import type {
  FormatChange,
  JsonType,
  Rehearsal,
  RehearsedColumn,
  Side,
} from './rehearsal.types';
import { Said, isShared } from './rehearsal.logic';

/** A value on screen: the exact JSON, or a word where nobody can show it. */
export interface Shown {
  json?: string;
  /** Below `rehearsal`: "a date", "no access". */
  word?: string;
  /** Names somebody, so it stays covered until it is asked for. */
  covered?: boolean;
}

/** One form a column can come in. */
export interface Choice {
  format: MaskFormat;
  json: string;
}

/** One field of the answer, now and then. */
export interface RecordRow {
  id: string;
  name: string;
  now: Shown;
  then: Shown;
  masked: boolean;
  changes: boolean;
  format: MaskFormat | null;
  /** The kind of value that a program gets for the one it had. */
  says: Said | null;
  same: string;
  /** Another form keeps a value that programs can read. */
  use: Choice | null;
  choices: Choice[];
  /** The column itself, to decide about it. */
  column?: RecordColumn;
  /** Besides: what goes along with it, why it is personal. */
  notes: Said[];
  /** The keys of the same record that it no longer matches. */
  apart?: string;
  /** It can only follow another column. */
  fixed?: boolean;
  fresh?: boolean;
  isDate?: boolean;
}

/** One record as this admin gets it. */
export interface Sample {
  row: Row;
  /** Fields that came masked for the admin, too. */
  masked: string[];
  /** The people in it are made up, so nothing needs covering. */
  madeUp?: boolean;
}

type Formats = NonNullable<MaskedColumn['formats']>;

/** The exact value, also from a server that only sends it as text. */
function jsonOf({ format, example, ...more }: Formats[number]): unknown {
  if (more.json !== undefined) return more.json;
  if (example === null || format === 'null') return null;
  return format === 'number' ? Number(example) : example;
}

const TYPES: Partial<Record<MaskFormat, JsonType>> = {
  number: 'number',
  null: 'null',
  year_month: 'year_month',
  year_iso: 'year',
};

/** A side of a change by what the scan knows of the column. */
export function sideOf(
  values: Values,
  column?: Pick<RecordColumn, 'format' | 'example' | 'formats' | 'jsonType'>,
  as?: MaskFormat | null
): Side {
  const type = column?.jsonType ?? null;
  if (values === 'real') {
    return { values, format: null, jsonType: type, json: null };
  }
  const format = as ?? column?.format ?? null;
  const found = column?.formats?.find(f => f.format === format);
  const json = found
    ? jsonOf(found)
    : format
      ? jsonOf({ format, example: column?.example ?? null, label: '' })
      : undefined;
  return {
    values,
    format,
    jsonType:
      found?.jsonType ??
      (json === null ? 'null' : ((format && TYPES[format]) ?? 'text')),
    json,
  };
}

/** A change of one column that nobody has rehearsed. */
export const planned = (
  ref: ColumnRef,
  now: Side,
  then: Side,
  kind: string | null = null
): RehearsedColumn => ({
  ...ref,
  class: kind,
  now,
  then,
  read: null,
  stops: [],
  starts: [],
  notKnown: null,
  findsExact: ['identity', 'quasi'].includes(tierOf(kind) ?? ''),
  sameIn: [],
});

/** What text comes as while nobody has decided about its column. */
const HELD = '***';

/** The JSON of a masked value. One that does not look masked is not drawn. */
function textOf({ json, format }: Pick<Side, 'json' | 'format'>): string {
  if (json === undefined) return '';
  const safe =
    typeof json !== 'string' || json === HELD || isMaskedText(json, format)
      ? json
      : MASK_GLYPH.repeat(8);
  return JSON.stringify(safe);
}

const DATE = /^(\d{4})-(\d{2})/;
/** What of a date stays can be told by the date itself. */
const OF_DATE: Partial<Record<MaskFormat, (y: string, m: string) => string>> = {
  year_month: (y, m) => `${y}-${m}`,
  year_iso: y => y,
  year: y => `${y}-${MASK_GLYPH.repeat(2)}-${MASK_GLYPH.repeat(2)}`,
};
function thenOf(side: Pick<Side, 'json' | 'format'>, now: Shown): string {
  const make = side.format && OF_DATE[side.format];
  const found = now.json && DATE.exec(now.json.slice(1));
  return make && found
    ? JSON.stringify(make(found[1], found[2]))
    : textOf(side);
}

/** Dates, codes and numbers of a case name nobody by themselves. */
const isCovered = (kind: string | null): boolean => !isShared(kind);

function storedOf(
  { column, class: kind, now }: RehearsedColumn,
  type: JsonType | null,
  sample: Sample | null
): Shown {
  const word = `type.${type && type !== 'null' ? type : 'value'}`;
  if (now.values === 'masked') return { json: textOf(now) };
  if (!sample) return { word };
  const name = Object.keys(sample.row).find(
    field => field.toLowerCase() === column.toLowerCase()
  );
  if (!name || sample.masked.includes(name)) return { word };
  const value = sample.row[name];
  return {
    json: JSON.stringify(value),
    covered:
      !sample.madeUp && value !== null && value !== '' && isCovered(kind),
  };
}

const DATES: Array<JsonType | null> = ['date', 'datetime'];

/** What the pair of kinds means for a program. */
function saysOf(now: Side, then: Side): Said | null {
  if (then.values === 'real') return null;
  const [was, is] = [now.jsonType, then.jsonType];
  const { format, json } = then;
  const example =
    typeof json === 'number' || typeof json === 'string' ? json : null;
  const nothing = wayOf({ gets: 'masked', format, example }) === 'nothing';
  if (nothing || is === 'null') return { key: 'gets.empty' };
  if (is === 'year_month' || is === 'year') return { key: `gets.${is}` };
  if (is === 'number') return { key: 'gets.number' };
  if (was && was !== 'text' && was !== 'null') {
    return { key: `gets.textFor.${was}` };
  }
  return { key: `gets.${then.format ?? 'redact'}` };
}

/** A form that a program can go on reading where this one is only dots. */
function useOf(
  now: Side,
  then: Side,
  choices: Choice[],
  kind: string | null
): Choice | null {
  if (then.values === 'real') return null;
  // One value for all cannot be grouped, a stand-in can.
  if (then.format === 'redact' && now.jsonType === 'text' && isShared(kind)) {
    return choices.find(c => c.format === 'token') ?? null;
  }
  if (then.jsonType === now.jsonType) return null;
  const wanted: MaskFormat[] = DATES.includes(now.jsonType)
    ? then.jsonType === 'year_month' || then.jsonType === 'year'
      ? []
      : ['year_month', 'year_iso']
    : now.jsonType === 'number'
      ? ['number']
      : [];
  for (const format of wanted) {
    const found = choices.find(c => c.format === format);
    if (found) return found;
  }
  return null;
}

/** "claims.member_id": the columns with the same stand-in. */
export const sameColumns = ({ service, sameIn }: RehearsedColumn): string =>
  IN_ROW.format(
    sameIn.map(id =>
      id.startsWith(`${service}.`) ? id.slice(service.length + 1) : id
    )
  );
const IN_ROW = new Intl.ListFormat('en-US', { type: 'conjunction' });

export function rowOf(
  column: RehearsedColumn,
  known: RecordColumn | undefined,
  sample: Sample | null
): RecordRow {
  const id = columnId(column);
  const type = column.now.jsonType ?? known?.jsonType ?? null;
  const now = { ...column.now, jsonType: type };
  const { then } = column;
  const stored = storedOf(column, type, sample);
  // The stand-in is an example, not the one of this value, so they are no pair.
  const shown =
    then.values === 'masked' &&
    now.values === 'real' &&
    !stored.covered &&
    (then.format === 'number' || (then.format === 'token' && !sample?.madeUp))
      ? storedOf(column, type, null)
      : stored;
  // Several forms can come out as the same value; the one in use stays.
  const choices = (known?.formats ?? [])
    .map(f => ({
      format: f.format,
      json: thenOf({ json: jsonOf(f), format: f.format }, shown),
    }))
    .filter(
      ({ json, format }, i, all) =>
        format === then.format ||
        !all.some(
          (o, at) =>
            o.json === json &&
            (o.format === then.format || (at < i && o.format !== format))
        )
    );
  const changes =
    now.values !== then.values ||
    (then.values === 'masked' && now.format !== then.format);
  const text = then.values === 'masked' ? thenOf(then, shown) : '';
  return {
    id,
    name: column.column,
    now: shown,
    then:
      then.values === 'real'
        ? now.values === 'real'
          ? shown.covered
            ? { word: 'asStored' }
            : shown
          : { word: 'asStored' }
        : text
          ? { json: text }
          : { word: 'covered' },
    masked: then.values === 'masked',
    changes,
    format: then.format,
    says: changes || then.values === 'masked' ? saysOf(now, then) : null,
    same: then.values === 'masked' ? sameColumns(column) : '',
    use:
      changes || then.values === 'masked'
        ? useOf(now, then, choices, column.class)
        : null,
    choices,
    column: known,
    isDate: DATES.includes(type),
    notes: [
      ...(column.waits && !changes ? [{ key: 'word.undecided' }] : []),
      ...(then.values === 'masked' &&
      known?.chosen &&
      then.format === known.format
        ? [chosenWords(known.chosen)]
        : []),
    ],
  };
}

const CHOSEN_ON = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
});
/** "This form was chosen for the column on Dec 27 by Dora." */
export function chosenWords({
  by,
  at,
}: NonNullable<RecordColumn['chosen']>): Said {
  const date = parseDfDate(at);
  const when = date ? CHOSEN_ON.format(date) : '';
  return {
    key: `chosen${when ? 'On' : ''}${by ? 'By' : ''}`,
    params: { when, by },
  };
}

/** The record that shows the most of the fields that change. */
export function fullestOf(rows: Row[], fields: string[]): Row | null {
  const filled = (row: Row) =>
    fields.filter(name => row[name] !== null && row[name] !== '').length;
  return rows.reduce<Row | null>(
    (best, row) => (!best || filled(row) > filled(best) ? row : best),
    null
  );
}

/** Columns by the table they are in, those with a value that programs may
 *  stumble over first. */
export function byTable<T extends ColumnRef>(
  columns: T[]
): Array<{ id: string; service: string; table: string; columns: T[] }> {
  const tables = new Map<
    string,
    { id: string; service: string; table: string; columns: T[] }
  >();
  for (const column of columns) {
    const { service, table } = column;
    const id = `${service}.${table}`;
    const found = tables.get(id) ?? { id, service, table, columns: [] };
    found.columns.push(column);
    tables.set(id, found);
  }
  return [...tables.values()];
}

const NOT_SAID: Side = {
  values: 'masked',
  format: null,
  jsonType: null,
  json: undefined,
};

/** Nothing, or another number where rows must stay apart. */
function withoutForm(said: Parameters<typeof arrivesAs>[0]): Side {
  const comes = arrivesAs(said);
  return comes.as === 'covered' && comes.example
    ? {
        values: 'masked',
        format: 'number',
        jsonType: 'number',
        json: Number(comes.example),
      }
    : {
        values: 'masked',
        format: 'null',
        jsonType: 'null',
        json: (comes.as === 'nothing' && comes.text) || null,
      };
}

/** The columns a caller reads, as they come now. */
export function columnsNow(
  { callers }: RealValues,
  id: string,
  scan: ReadonlyMap<string, RecordColumn & { class?: string | null }>
): RehearsedColumn[] {
  const caller = callers.find(c => `${c.kind}|${c.id}` === id);
  return (caller?.reads ?? []).flatMap(({ service, table, columns }) =>
    columns
      .filter(({ gets }) => gets !== 'refused')
      .map(({ name: column, gets, class: kind, format, example }) => {
        const ref = { service, table, column };
        const known = scan.get(columnId(ref));
        const form = format as MaskFormat | null;
        const seen =
          known ?? (example === null ? null : { format: form, example });
        const side =
          gets === 'held' || (form as string) === 'nothing'
            ? withoutForm({ gets, format, example })
            : gets === 'real' || seen
              ? sideOf(gets as Values, seen ?? undefined, form)
              : { ...NOT_SAID, format: form };
        return {
          ...planned(ref, side, side, kind),
          ...(gets === 'held' && { waits: true as const }),
        };
      })
  );
}

/**
 * What a request changes, by the lists alone: shown until the server has
 * looked at the calls, and for good where a server cannot do that. So of the
 * calls it says nothing.
 */
export function plannedBy(
  values: RealValues,
  { changes = [], column: whole }: ValuesRequest,
  formats: FormatChange[],
  scan: ReadonlyMap<string, RecordColumn>
): Rehearsal {
  const asked = new Map(formats.map(f => [columnId(f), f.format]));
  const callers = values.callers.flatMap(caller => {
    if (!caller.active) return [];
    const own = changes.find(
      ({ kind, id }) => kind === caller.kind && id === caller.id
    );
    const columns = columnsNow(values, `${caller.kind}|${caller.id}`, scan)
      .map(column => {
        const id = columnId(column);
        const picked = own?.columns?.find(c => columnId(c) === id);
        const then =
          picked?.values ??
          (whole && columnId(whole) === id ? whole.values : null) ??
          own?.values ??
          column.now.values;
        const format = asked.get(id);
        return then === column.now.values && !format
          ? column
          : { ...column, then: sideOf(then, scan.get(id), format) };
      })
      .filter(
        ({ now, then }) =>
          now.values !== then.values ||
          (then.values === 'masked' && now.format !== then.format)
      );
    if (!columns.length) return [];
    return [
      {
        kind: caller.kind,
        id: caller.id,
        name: caller.name,
        roleId: caller.roleId,
        verdict: 'not_known' as const,
        kinds: null,
        calls: null,
        callsBy: null,
        callsFrom: null,
        why: [],
        notKnown: [],
        columns,
        writes: [],
        limit: null,
        recorded: [],
      },
    ];
  });
  return { callers, more: 0, unchanged: [] };
}

/** Column id -> who else gets it masked, now or with a change, by name. */
export function alsoMaskedIn(
  { callers }: RealValues,
  own: { kind: string; id: string } | null,
  { callers: changed }: Pick<Rehearsal, 'callers'> = { callers: [] }
): Map<string, string> {
  const also = new Map<string, Set<string>>();
  const add = (ref: ColumnRef, name: string) => {
    const id = columnId(ref);
    also.set(id, (also.get(id) ?? new Set()).add(name));
  };
  const others = <T extends { kind: string; id: string }>(all: T[]) =>
    all.filter(c => !(own && c.kind === own.kind && c.id === own.id));
  for (const { name, active, reads } of others(callers)) {
    if (!active) continue;
    for (const { service, table, columns } of reads) {
      columns
        .filter(({ gets }) => gets === 'masked')
        .forEach(({ name: column }) => add({ service, table, column }, name));
    }
  }
  for (const { name, columns } of others(changed)) {
    columns
      .filter(({ then }) => then.values === 'masked')
      .forEach(column => add(column, name));
  }
  return new Map([...also].map(([id, names]) => [id, firstNames([...names])]));
}
