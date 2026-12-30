import { MASK_GLYPH } from 'src/app/adf-data-masking/mask-format';
import { MaskingNotice } from 'src/app/adf-data-explorer/masking-notice';
import {
  API_KEY_HEADER,
  SESSION_TOKEN_HEADER,
} from 'src/app/shared/constants/http-headers';
import { AppError } from 'src/app/shared/utilities/app-error';

export const ROW_LIMIT = 10;
/** More text than this in one cell is never read, only slow to lay out. */
const MAX_CELL = 160;
/** Not the sign of the server for a masked value. */
const COVERED = '(covered)';

/** Who looks: the signed-in admin, somebody without a key or with one the
 *  server does not know, or the id of a key. */
export type Viewer = 'you' | 'none' | 'wrong' | number;

/** What the call with a key the server does not know is made with. */
export const WRONG_KEY = 'not-a-key-of-this-server';

export interface Cell {
  /** Masked: not as it is stored, whatever stands there instead. */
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
  /** The same as the server sent it. */
  records?: Record<string, unknown>[];
  /** What came instead of records. */
  body?: unknown;
  error?: AppError;
}

/** Kept by tools or full of things nobody comes to look at. */
const TECHNICAL =
  /^_|^(sys|pg_|sqlite_|dtproperties|spatial_ref|flyway|schema_)|migrations?$|_?(archive|backup|bak|old|tmp|temp|logs?|audit|history|sessions?|cache|jobs)$/i;
const PRIVATE = /ssn|secret|passw|token|credential|vault|private/i;

/** Tables in the order in which one of them opens by itself: real tables
 *  before views, and before all others the one the API is named after. */
export function openingOrder(
  tables: string[],
  views: ReadonlySet<string> = new Set(),
  service = ''
): string[] {
  const words = service.toLowerCase().split(/[^a-z0-9]+/);
  const rank = (name: string) =>
    PRIVATE.test(name)
      ? 3
      : TECHNICAL.test(name.replace(/^.*\./, ''))
        ? 2
        : views.has(name)
          ? 1
          : words.includes(name.replace(/^.*\./, '').toLowerCase())
            ? -1
            : 0;
  return tables
    .map((name, i) => ({ name, i, rank: rank(name) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(t => t.name);
}

/** The names of the tables. The page of an API and the rows on it ask with the
 *  same words, so that it is one request. */
export const tablesPath = (service: string): string =>
  `${encodeURIComponent(service)}/_table?fields=name,is_view`;

export type ListedTable = string | { name?: string; isView?: boolean };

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
        : `${API_KEY_HEADER}: ${
            viewer === 'wrong' ? WRONG_KEY : (apiKey ?? 'YOUR_API_KEY')
          }`;
  return [`curl '${url}'`, ...(header ? [`  -H '${header}'`] : [])].join(
    ' \\\n'
  );
}

/** Rows as the server sent them. Its header says which columns it masked. */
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
          !!notice?.partial,
          named.has(column.toLowerCase())
        )
      )
    ),
  };
}

/** The answer as text. Covered values have no place in it either. */
export function jsonOf(answer: Answer, covered: ReadonlySet<string>): string {
  return jsonText(
    answer.records ? { resource: answer.records } : answer.body,
    covered
  );
}

/** What the server sent, to read. */
export function jsonText(body: unknown, covered: ReadonlySet<string>): string {
  if (!body || typeof body !== 'object') return '';
  const { resource } = body as { resource?: unknown };
  const shown =
    covered.size && Array.isArray(resource)
      ? {
          ...body,
          resource: resource.map(record =>
            Object.fromEntries(
              Object.entries(record ?? {}).map(([name, value]) => [
                name,
                covered.has(name) && value !== null ? COVERED : value,
              ])
            )
          ),
        }
      : body;
  return JSON.stringify(shown, null, 2);
}

function toCell(
  value: unknown,
  /** More columns are masked than the server named. */
  someUnnamed: boolean,
  columnMasked: boolean
): Cell {
  if (value === null || value === undefined) {
    return { kind: columnMasked ? 'masked' : 'null', text: null };
  }
  const text = typeof value === 'object' ? JSON.stringify(value) : `${value}`;
  return {
    kind:
      columnMasked || (someUnnamed && text.includes(MASK_GLYPH))
        ? 'masked'
        : 'text',
    text: text.length > MAX_CELL ? `${text.slice(0, MAX_CELL)}…` : text,
  };
}
