import { arrivedAs } from '../shared/access/what-arrives';
import type { Caller } from '../shared/access/access.types';
import { canCall } from '../shared/access/access-rule';
import { API_KEY_HEADER } from '../shared/constants/http-headers';
import type { Viewer } from '../shared/live/live-data';

/** Rows of a try: enough to see what they look like. */
export const TRY_ROWS = 2;

export interface Target {
  /** The API, by its name in the address. */
  api: string;
  table: string;
}

export type Outcome = 'rows' | 'empty' | 'refused' | 'limited' | 'failed';

/** A call that was really made. */
export interface Tried extends Target {
  id: number;
  at: Date;
  viewer: Viewer;
  /** Below /api/v2/. */
  path: string;
  /** 0: no answer. */
  status: number;
  ms: number;
  outcome: Outcome;
  rows: number;
  /** Columns that the server covered. */
  covered: string[];
  /** It did what the role says. Null: nobody can say beforehand. */
  expected: boolean | null;
  body: unknown;
}

/** One line of an answer. */
export interface BodyLine {
  before: string;
  /** Instead of the value. `hidden`: it arrived, and is not shown here. */
  bar?: 'covered' | 'hidden';
  after: string;
  /** Its word, a key of the texts. */
  note?: string;
}

const part = (text: string) => encodeURIComponent(text).replace(/'/g, '%27');

export const pathOf = ({ api, table }: Target): string =>
  `${part(api)}/_table/${part(table)}?limit=${TRY_ROWS}`;

/** Whether the role of a key lets it read a table. */
export const mayRead = (caller: Caller, { api, table }: Target): boolean =>
  caller.active &&
  caller.roleActive &&
  canCall(caller.rows, api, 'GET', `_table/${table}`);

/** What the answer of a call means. A key that is unknown or missing is
 *  answered with 400 as well. */
export function outcomeOf(
  status: number,
  body: unknown,
  viewer: Viewer
): { outcome: Outcome; rows: number } {
  const records = (body as { resource?: unknown } | null)?.resource;
  if (status >= 200 && status < 300 && Array.isArray(records)) {
    return {
      outcome: records.length ? 'rows' : 'empty',
      rows: records.length,
    };
  }
  const refused =
    status === 401 ||
    status === 403 ||
    ((viewer === 'none' || viewer === 'wrong') && status === 400);
  return {
    outcome: refused ? 'refused' : status === 429 ? 'limited' : 'failed',
    rows: 0,
  };
}

/** Whether the answer is the one that the role says. */
export function asExpected(
  outcome: Outcome,
  viewer: Viewer,
  may: boolean
): boolean | null {
  if (outcome === 'failed') return false;
  if (outcome === 'limited') return null;
  const got = outcome !== 'refused';
  if (typeof viewer === 'number') return got === may;
  return viewer === 'you' ? got : !got;
}

/** Where this key has to be refused: first the tables with sensitive columns,
 *  then those of the same API. Empty: it may read everything there is. */
export function forbiddenFor(
  caller: Caller,
  here: Target,
  all: readonly Target[],
  sensitive: (target: Target) => boolean = () => false
): Target[] {
  const weight = (target: Target) =>
    (sensitive(target) ? 2 : 0) + (target.api === here.api ? 1 : 0);
  return all
    .filter(target => !mayRead(caller, target))
    .sort((a, b) => weight(b) - weight(a));
}

const VALUE = /^(\s*(?:\{ )?"((?:[^"\\]|\\.)*)": )(.*?)(,?)$/;
const MOST_LINES = 60;

/** The answer line by line. `covered`: by the server. `hidden`: personal, and
 *  it arrived as it is stored; it is not shown before somebody asks. */
export function bodyLines(
  body: unknown,
  covered: ReadonlySet<string>,
  hidden: ReadonlySet<string>
): BodyLine[] {
  if (body === null || body === undefined || body === '') return [];
  const text = typeof body === 'string' ? body : JSON.stringify(body, null, 2);
  const lines = text.split('\n');
  // What is said about a column is said once.
  const said = new Set<string>();
  const once = (name: string, line: BodyLine): BodyLine => {
    if (said.has(name)) return { ...line, note: undefined };
    said.add(name);
    return line;
  };
  const shown = lines.slice(0, MOST_LINES).map((line): BodyLine => {
    const [, before, name, value, after] = VALUE.exec(line) ?? [];
    if (!before || /^[[{]/.test(value)) return { before: line, after: '' };
    if (covered.has(name.toLowerCase())) {
      const { as } = arrivedAs(
        value === 'null' ? null : value.replace(/^"|"$/g, ''),
        true
      );
      return once(
        name,
        as === 'covered'
          ? { before, bar: 'covered', after, note: 'arrives.covered' }
          : {
              before: before + value,
              after,
              note: as === 'nothing' ? 'arrives.nothing' : 'stop.proof.part',
            }
      );
    }
    return hidden.has(name.toLowerCase()) && value !== 'null'
      ? once(name, { before, bar: 'hidden', after, note: 'stop.proof.hidden' })
      : { before: line, after: '' };
  });
  return lines.length > MOST_LINES
    ? [...shown, { before: '…', after: '' }]
    : shown;
}

/** The call for a page in a browser. */
export function fetchFor(url: string, apiKey: string): string {
  return [
    'const answer = await fetch(',
    `  ${JSON.stringify(url)},`,
    `  { headers: { ${JSON.stringify(API_KEY_HEADER)}: ${JSON.stringify(apiKey)} } }`,
    ');',
    'const { resource } = await answer.json();',
  ].join('\n');
}
