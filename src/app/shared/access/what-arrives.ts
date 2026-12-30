/** What a caller gets of a column: as it is stored, covered, or nothing. There
 *  is no fourth. Every page takes the word from here (`wayOf`), and a value
 *  that came from `arrivedAs`; `df-arrives` draws both. */
export type Way = 'stored' | 'covered' | 'nothing';

/** What a server says of a column for one caller, in any of its answers. */
export interface Said {
  /** `real`, `covered` or `masked`, `held`, `format:null` */
  gets: string;
  format?: string | null;
  /** Null: a program gets null. Missing: nobody knows one. */
  example?: string | number | null;
}

/** Whether somebody has said it for this caller is another matter than what
 *  arrives: until then it is held back, and what comes is one of the three. */
export interface Got {
  way: Way;
  /** Nobody has decided, and it is held back until then. */
  waits: boolean;
  /** Somebody chose this for the caller alone, whatever the column is. */
  chosen?: true;
  /** It comes as it is stored, and nobody has decided whether it is personal. */
  open?: true;
  /** The form it has for this caller, with an example, where they are known. */
  form?: Pick<Said, 'format' | 'example'>;
}

/** Forms in which no part and no stand-in of a value is left. */
const NOTHING = new Set(['null', 'held', 'nothing']);
/** Another whole number: rows stay apart and linked, so this is a cover. */
const NUMBER = /^-?\d+$/;
/** Text that a column cannot do without. */
const STARS = '***';

export function wayOf(said: Said): Way {
  const { gets, example } = said;
  if (gets === 'real') return 'stored';
  const own = gets.startsWith('format:') ? gets.slice(7) : null;
  const format = said.format ?? own ?? (gets === 'held' ? gets : null);
  // Dots stand for text only: a number has nothing to show in its place.
  if (format === 'redact' && example === null) return 'nothing';
  return !format || !NOTHING.has(format) || NUMBER.test(`${example ?? ''}`)
    ? 'covered'
    : 'nothing';
}

export const gotOf = (said: Said): Got => ({
  way: wayOf(said),
  waits: said.gets === 'held',
});

/** How a value arrives, for the eye. `waits`: until somebody decides. */
export type Arrives = (
  | { as: 'text'; text: string }
  /** Stored like this. */
  | { as: 'empty'; text: 'null' | '' }
  /** What is left of it can be read. */
  | { as: 'part'; text: string; format?: string }
  /** Another value in its place. */
  | { as: 'covered'; example?: string }
  /** `text`: what stands there instead, where a column cannot be empty. */
  | { as: 'nothing'; text?: string }
  | { as: 'stored' }
  /** Comes as it is stored, and the person looking does not see it. */
  | { as: 'hidden' }
  | { as: 'unknown' }
  | { as: 'none' }
) & { waits?: true };

/** What is left of a value in these forms can be read. */
const PARTS = new Set(['year', 'year_month', 'last4', 'initial', 'domain']);

/** How a column will arrive, from an example that the server made. */
export function arrivesAs(said: Said): Arrives {
  const waits = said.gets === 'held' && { waits: true as const };
  const { format, example } = said;
  const text = example === null || example === undefined ? '' : `${example}`;
  switch (wayOf(said)) {
    case 'stored':
      return text ? { as: 'text', text } : { as: 'stored' };
    case 'nothing':
      return { as: 'nothing', ...(text && { text }), ...waits };
    case 'covered':
      return text && format && PARTS.has(format)
        ? { as: 'part', text: text.replace(/[-•]+$/, ''), format, ...waits }
        : { as: 'covered', ...(text && { example: text }), ...waits };
  }
}

const GLYPHS = /^[*\u2022\s.\-/()]+$/;
/** NAME_da11dfa7: the same one stands for the same value every time. */
const STAND_IN = /^[A-Z][A-Z_]*_[0-9a-f]{6,}$/;
/** A year is a part of a date. */
const YEAR = /^(19|20)\d\d$/;

const textOf = (value: unknown): string =>
  value !== null && typeof value === 'object'
    ? JSON.stringify(value)
    : `${value}`;

/** A value that came in an answer. `said`: what is known of its column; true:
 *  only that it does not come as it is stored. */
export function arrivedAs(value: unknown, said: Got | boolean): Arrives {
  const way = said === true ? null : said ? said.way : 'stored';
  const waits = typeof said === 'object' &&
    said.waits && { waits: true as const };
  const text = textOf(value ?? null);
  const none = value === null || value === undefined || value === '';
  if (none && (way === 'stored' || way === 'covered')) {
    return { as: 'empty', text: value === '' ? '' : 'null' };
  }
  if (way === 'stored') return { as: 'text', text };
  if (none) return { as: 'nothing', ...waits };
  if (text === STARS && way !== 'covered') {
    return { as: 'nothing', text, ...waits };
  }
  return isCover(text)
    ? { as: 'covered', example: text, ...waits }
    : { as: 'part', text, ...waits };
}

/** Wide enough to be seen, different from line to line, and never as long as
 *  the value was. */
export const barWidth = (row: number): number => [11, 9, 12, 10][row % 4];

/** Nothing of the real value is left in it. */
const isCover = (text: string): boolean =>
  GLYPHS.test(text) ||
  STAND_IN.test(text) ||
  (NUMBER.test(text) && !YEAR.test(text));
