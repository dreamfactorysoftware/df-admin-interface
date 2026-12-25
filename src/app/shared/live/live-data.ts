import { MASK_GLYPH, TOKEN_RE } from 'src/app/adf-data-masking/mask-format';
import { MaskingNotice } from 'src/app/adf-data-explorer/masking-notice';
import {
  API_KEY_HEADER,
  SESSION_TOKEN_HEADER,
} from 'src/app/shared/constants/http-headers';
import { AppError } from 'src/app/shared/utilities/app-error';

export const ROW_LIMIT = 10;
/** More text than this in one cell is never read, only slow to lay out. */
const MAX_CELL = 160;

/** Who looks: the signed-in admin, nobody, or the id of a key. */
export type Viewer = 'you' | 'none' | number;

export interface Cell {
  kind: 'text' | 'null' | 'masked';
  /** Null for a masked value that has no text form, such as a number. */
  text: string | null;
}

export interface Answer {
  state: 'rows' | 'empty' | 'refused' | 'failed';
  /** 0 when nothing came back. */
  status: number;
  ms: number;
  columns: string[];
  rows: Cell[][];
  error?: AppError;
}

/** Kept by tools or full of things nobody comes to look at. */
const TECHNICAL =
  /^_|^(sys|pg_|sqlite_|dtproperties|spatial_ref|flyway|schema_)|migrations?$|_?(archive|backup|bak|old|tmp|temp|logs?|audit|history|sessions?|cache|jobs)$/i;
const PRIVATE = /ssn|secret|passw|token|credential|vault|private/i;

/** Tables in the order in which one of them opens by itself. */
export function openingOrder(tables: string[]): string[] {
  const rank = (name: string) =>
    PRIVATE.test(name) ? 2 : TECHNICAL.test(name.replace(/^.*\./, '')) ? 1 : 0;
  return tables
    .map((name, i) => ({ name, i, rank: rank(name) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(t => t.name);
}

/** `claims/_table/plan_rates?limit=10`, safe inside single quotes. */
export function requestPath(service: string, table: string): string {
  const part = (s: string) => encodeURIComponent(s).replace(/'/g, '%27');
  return `${part(service)}/_table/${part(table)}?limit=${ROW_LIMIT}`;
}

/** The same call for a terminal. A session is never written out. */
export function curlFor(url: string, viewer: Viewer, apiKey?: string): string {
  const header =
    viewer === 'you'
      ? `${SESSION_TOKEN_HEADER}: YOUR_SESSION_TOKEN`
      : viewer === 'none'
        ? null
        : `${API_KEY_HEADER}: ${apiKey ?? 'YOUR_API_KEY'}`;
  return [`curl '${url}'`, ...(header ? [`  -H '${header}'`] : [])].join(
    ' \\\n'
  );
}

/** Rows as the server sent them. Only a value that came masked is drawn so. */
export function readRows(
  records: Record<string, unknown>[],
  notice: MaskingNotice | null
): Pick<Answer, 'columns' | 'rows'> {
  const columns = [...new Set(records.flatMap(r => Object.keys(r)))];
  const named = new Set((notice?.fields ?? []).map(f => f.toLowerCase()));
  return {
    columns,
    rows: records.map(record =>
      columns.map(column =>
        toCell(
          record[column],
          !!notice?.masked,
          named.has(column.toLowerCase())
        )
      )
    ),
  };
}

function toCell(value: unknown, anyMasked: boolean, columnMasked: boolean) {
  if (value === null || value === undefined) {
    return { kind: columnMasked ? 'masked' : 'null', text: null } as Cell;
  }
  const text = typeof value === 'object' ? JSON.stringify(value) : `${value}`;
  const masked =
    (anyMasked && text.includes(MASK_GLYPH)) ||
    (columnMasked && TOKEN_RE.test(text));
  return {
    kind: masked ? 'masked' : 'text',
    text: text.length > MAX_CELL ? `${text.slice(0, MAX_CELL)}…` : text,
  } as Cell;
}
