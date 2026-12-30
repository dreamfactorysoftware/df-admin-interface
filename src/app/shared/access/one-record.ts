import type { MaskFormat } from 'src/app/adf-data-masking/data-masking.catalog';
import type { ColumnFormat } from 'src/app/adf-data-masking/data-masking.types';
import type { Got } from './what-arrives';
import type { Scanned } from '../calls/leaving';
import type { JsonType } from '../rehearsal/rehearsal.types';
import { jsonTypeOf } from '../rehearsal/json-type';

/** A personal column, with how masking renders one of its values. */
export interface RecordColumn {
  name: string;
  example?: string | null;
  format?: MaskFormat | null;
  /** To decide about it; missing where no scan has seen it. */
  id?: string;
  /** The scan is not sure, and nobody has decided. */
  unsure?: boolean;
  /** Without a reason the compliance check stays open. */
  asksWhy?: boolean;
  /** The class a person gave it, which Undo has to give back. */
  decidedAs?: string | null;
  /** Why it is in the list, in words. */
  why?: string;
  /** What it can come as. */
  formats?: ColumnFormat[];
  /** What its stored value is for a program. */
  jsonType?: JsonType | null;
  /** The format set for this column alone. */
  ownFormat?: MaskFormat | null;
  /** Its form was chosen for this column, and so for every key. */
  chosen?: { by: string | null; at: string | null };
  class?: string | null;
  /** Said for whoever gets it, where no scan calls it personal. */
  got?: Got;
}

/** A table with personal data in it. */
export interface RecordTable {
  name: string;
  columns: RecordColumn[];
  /** No scan has read it, so nobody knows yet how it is masked. */
  unscanned: boolean;
}

/** What somebody just said about a column of a table. */
export interface Decided {
  table: string;
  column: RecordColumn;
  /** Its place among the others. */
  at: number;
  personal: boolean;
}

/** The personal columns after such a decision. */
export function withDecision<T>(
  columns: T[],
  { column, at, personal }: Decided,
  nameOf: (column: T) => string,
  own: T
): T[] {
  const rest = columns.filter(c => nameOf(c) !== column.name);
  if (personal) rest.splice(at, 0, own);
  return rest;
}

/** A key that names the same record as personal columns of other tables: with
 *  them it comes as the same stand-in. */
export interface Alike {
  class: string | null;
  /** Ids: service.table.column. */
  with: string[];
  decided?: boolean;
  /** How it comes together with them. */
  asLinked?: {
    format: MaskFormat;
    example: string | null;
    jsonType?: JsonType;
    json?: unknown;
  } | null;
}

export type ScannedValue = Scanned &
  Omit<RecordColumn, 'name' | 'unsure' | 'asksWhy' | 'decidedAs' | 'why'> & {
    why?: { text: string } | null;
    service?: string;
    reasonNeeded?: boolean;
    source?: string;
    type?: string;
    key?: { kind: string; ref: string | null } | null;
    alike?: Alike | null;
    formatFrom?: string | null;
    formatBy?: string | null;
    formatAt?: string | null;
  };

/** The personal columns of a table that a scan has read. */
export const toRecordTable = (
  name: string,
  columns: ScannedValue[]
): RecordTable => ({ name, columns: columns.map(toColumn), unscanned: false });

export const toColumn = ({
  column,
  example,
  format,
  id,
  reasonNeeded,
  source,
  verdict,
  why,
  formats,
  jsonType,
  type,
  ownFormat,
  class: as,
  alike,
  formatFrom,
  formatBy,
  formatAt,
}: ScannedValue): RecordColumn => ({
  name: column,
  example,
  format,
  // Nobody decides about it here: it follows the others.
  ...(!alike && { id }),
  unsure: verdict === 'review',
  asksWhy: reasonNeeded,
  ...(why && { why: why.text }),
  class: as ?? null,
  jsonType: jsonType ?? jsonTypeOf(type),
  ...(formats?.length && { formats }),
  ...(ownFormat && { ownFormat }),
  ...(formatFrom === 'column' && {
    chosen: { by: formatBy ?? null, at: formatAt ?? null },
  }),
  ...(source === 'admin' && { decidedAs: as }),
});

export type Row = Record<string, unknown>;

/** The kind that choosing a form decides for, where nobody has said yet whether
 *  the column is personal. */
export const decidedByForm = ({
  unsure,
  decidedAs,
  class: as,
}: RecordColumn): { decides?: string } =>
  unsure && !decidedAs && as ? { decides: as } : {};

/** One answer: its first record and the fields that came masked. */
export interface Answer {
  status: number;
  row: Row | null;
  masked: string[];
  /** More fields came masked than `masked` names. */
  partial?: boolean;
}

export interface Cell {
  kind:
    | 'value'
    | 'masked'
    | 'empty'
    | 'asIs'
    | 'afterScan'
    | 'closed'
    | 'unknown';
  text: string;
  /** Holds a personal value that stays covered until somebody asks. */
  personal: boolean;
  format?: MaskFormat | null;
}

const UNKNOWN: Cell = { kind: 'unknown', text: '', personal: false };

const has = (names: string[], name: string) =>
  names.some(other => other.toLowerCase() === name.toLowerCase());

/** The field of an answer; databases differ in how they write its name. */
function valueOf(row: Row, name: string): unknown {
  const key =
    name in row
      ? name
      : Object.keys(row).find(k => k.toLowerCase() === name.toLowerCase());
  return key === undefined ? undefined : row[key];
}

export function cellOf(
  answer: Answer | null,
  { name, format }: RecordColumn
): Cell {
  const value = answer?.row ? valueOf(answer.row, name) : undefined;
  if (!answer || value === undefined) return UNKNOWN;
  if (has(answer.masked, name)) {
    return {
      kind: 'masked',
      text: value === null ? '' : String(value),
      // Of free text only a part is masked.
      personal: format === 'span' && value !== null,
      format: value === null ? 'null' : format,
    };
  }
  if (value === null || value === '') {
    return { kind: 'empty', text: '', personal: false };
  }
  if (answer.partial) return UNKNOWN;
  return {
    kind: 'value',
    text: typeof value === 'object' ? JSON.stringify(value) : String(value),
    personal: true,
  };
}

/** How masking renders such a column, by the last scan. */
export function exampleCell({ example, format }: RecordColumn): Cell {
  return {
    kind: 'masked',
    text: example ?? '',
    personal: false,
    format: example ? format : format ? 'null' : null,
  };
}

/** Whether two answers begin with the same record. Without a column that both
 *  give as it is, nobody can tell. */
export function sameRecord(a: Answer, b: Answer): boolean {
  if (!a.row || !b.row) return false;
  const shared = Object.keys(a.row).filter(
    name =>
      name in (b.row as Row) && !has(a.masked, name) && !has(b.masked, name)
  );
  return (
    shared.length > 0 &&
    shared.every(
      name => JSON.stringify(a.row?.[name]) === JSON.stringify(b.row?.[name])
    )
  );
}

/** Which personal columns of a table came as they are, by an answer. */
export function cameReal(answer: Answer, table: RecordTable): string[] {
  return table.columns
    .filter(column => cellOf(answer, column).kind === 'value')
    .map(({ name }) => name);
}
