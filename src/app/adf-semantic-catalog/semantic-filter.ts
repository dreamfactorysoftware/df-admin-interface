/**
 * DreamFactory filter (and order) strings as rows an admin can edit, and back.
 *
 * Reading repeats the server's parser step by step (df-core
 * DbLogicalOperators::wrapBareConditions, df-sqldb Table::parseFilterString),
 * because its quirks decide what a filter means:
 * - operators are searched without regard to quotes, in a fixed order, so
 *   `name like '%made in china%'` is cut at " in ";
 * - `contains 'x'` looks for the quotes too, so "contains" is written as
 *   `like '%x%'`, which also is the only form that takes a {param};
 * - there is no escape for a quote inside a literal.
 * Whatever does not read with certainty (NOT, BETWEEN, mixed and/or, functions,
 * lookups) comes back as null and stays text. Whatever is written is read back
 * by the same parser first (conditionProblem), never sent on trust.
 */

export type FilterOp =
  | '='
  | '!='
  | '>'
  | '>='
  | '<'
  | '<='
  | 'contains'
  | 'starts with'
  | 'ends with'
  | 'in'
  | 'not in'
  | 'is null'
  | 'is not null'
  | 'like';

export type FilterJoin = 'and' | 'or';

export interface FilterCondition {
  column: string;
  op: FilterOp;
  /** The fixed value, as text. */
  value: string;
  /** The fixed values of "in" and "not in". */
  values: string[];
  /** The {param} an agent fills in, in place of the fixed value. */
  param: string | null;
  /** The text this was read from: written back as it is until it is edited. */
  source?: string;
}

export interface FilterRows {
  join: FilterJoin;
  conditions: FilterCondition[];
}

/** How a column's values are typed in and written down. */
export type ValueKind =
  | 'text'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'date'
  | 'unknown';

const ALL_OPS: FilterOp[] = [
  '=',
  '!=',
  '>',
  '>=',
  '<',
  '<=',
  'contains',
  'starts with',
  'ends with',
  'in',
  'not in',
  'is null',
  'is not null',
  'like',
];
/** Pattern operators: DreamFactory casts the value first, so text columns only. */
const TEXT_OPS: FilterOp[] = ['contains', 'starts with', 'ends with', 'like'];
const BOOLEAN_OPS: FilterOp[] = ['=', '!=', 'is null', 'is not null'];

export const isListOp = (op: FilterOp) => op === 'in' || op === 'not in';
export const isNullOp = (op: FilterOp) =>
  op === 'is null' || op === 'is not null';

/** The operators worth offering for a column, the current one always included. */
export function operatorsFor(kind: ValueKind, current: FilterOp): FilterOp[] {
  if (kind === 'text' || kind === 'unknown') return ALL_OPS;
  return ALL_OPS.filter(
    op =>
      op === current ||
      (kind === 'boolean' ? BOOLEAN_OPS.includes(op) : !TEXT_OPS.includes(op))
  );
}

/** From a DreamFactory column type (DbSimpleTypes). */
export function valueKind(type: string | undefined): ValueKind {
  const t = (type ?? '').toLowerCase();
  if (!t) return 'unknown';
  if (t === 'boolean') return 'boolean';
  if (/^(date|datetime|timestamp)/.test(t)) return 'date';
  if (/^(decimal|double|float|money)/.test(t)) return 'number';
  if (
    /^(reference|user_id.*|(small|medium|big)?id|(tiny|small|medium|big)?int|integer)$/.test(
      t
    )
  ) {
    return 'integer';
  }
  return 'text';
}

/** The catalog's param type for a column's values. */
export function paramTypeFor(kind: ValueKind): string {
  return kind === 'text' || kind === 'unknown' ? 'string' : kind;
}

/** `limit` and `offset` are taken by the tool agents run a query with. */
const RESERVED = /^(limit|offset)$/i;

/** A valid {param} name from free text, '' when nothing in it can be used. */
export function toParamName(text: string): string {
  let name = text
    .trim()
    .replace(/\W+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!name) return '';
  if (/^\d/.test(name)) name = `_${name}`;
  return RESERVED.test(name) ? `${name}_value` : name;
}

/**
 * The name a param gets by default, unlike every name in `taken`. A limit says
 * so, or "opened_on >= {opened_on}" reads as a column compared with itself.
 */
export function paramNameFor(
  column: string,
  op: FilterOp,
  kind: ValueKind,
  taken: string[]
): string {
  const own = toParamName(column) || 'value';
  const from = op === '>' || op === '>=';
  const to = op === '<' || op === '<=';
  const base =
    kind === 'date'
      ? from
        ? 'start_date'
        : to
          ? 'end_date'
          : 'date'
      : from
        ? `min_${own}`
        : to
          ? `max_${own}`
          : own;
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base}_${n}`;
  return name;
}

// ----- the server's parser -----

/** DbComparisonOperators::getParsingOrder(): the first one found wins. */
const PARSING_ORDER = [
  '>=',
  '<=',
  '!=',
  '=',
  '<>',
  '>',
  '<',
  'GTE',
  'LTE',
  'NE',
  'EQ',
  'GT',
  'LT',
  'NOT IN',
  'IN',
  'ALL',
  'LIKE',
  'STARTS WITH',
  'ENDS WITH',
  'CONTAINS',
  'IS NULL',
  'IS NOT NULL',
];

const SCALAR_OPS: Record<string, FilterOp> = {
  '=': '=',
  EQ: '=',
  '!=': '!=',
  '<>': '!=',
  NE: '!=',
  '>': '>',
  GT: '>',
  '>=': '>=',
  GTE: '>=',
  '<': '<',
  LT: '<',
  '<=': '<=',
  LTE: '<=',
};

/** DbLogicalOperators, in the order they are tried; null = not shown as rows. */
const LOGICAL: Array<[string, FilterJoin | null]> = [
  ['&&', 'and'],
  ['AND', 'and'],
  ['||', 'or'],
  ['OR', 'or'],
  ['NOR', null],
  ['XOR', null],
];

const BOUND = `('(?:[^']|'')*'|"[^"]*"|[^\\s()]+)`;
const BETWEEN = new RegExp(
  `[A-Za-z_][\\w.]*\\s+(NOT\\s+)?BETWEEN\\s+${BOUND}\\s+AND\\s+${BOUND}`,
  'i'
);

/** Only single words are padded; "NOT IN" or "IS NULL" match anywhere. */
const padded = (op: string) => (/^[A-Za-z]+$/.test(op) ? ` ${op} ` : op);

/** ASCII only, like PHP's stripos: the length never changes. */
const lower = (s: string) => s.replace(/[A-Z]+/g, m => m.toLowerCase());
const find = (text: string, part: string) => lower(text).indexOf(lower(part));
const count = (text: string, char: string) => text.split(char).length - 1;

/** DbLogicalOperators::wrapBareConditions(): a = 1 and b = 2 -> (a = 1) AND (b = 2) */
function wrapBare(filter: string): string {
  const pieces: string[] = [];
  const joins: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < filter.length; i++) {
    const c = filter[i];
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === "'" || c === '"') {
      quote = c;
    } else if (c === '(') {
      depth++;
    } else if (c === ')') {
      depth--;
    } else if (!depth && /\s/.test(c)) {
      const op = LOGICAL.map(([word]) => word).find(
        word =>
          filter.substr(i + 1, word.length).toUpperCase() === word &&
          /[\s(]/.test(filter[i + 1 + word.length] ?? '')
      );
      if (!op) continue;
      pieces.push(filter.slice(start, i).trim());
      joins.push(op);
      i += op.length;
      start = i + 1;
    }
  }
  if (!joins.length) return filter;
  pieces.push(filter.slice(start).trim());
  if (pieces.includes('')) return filter;
  return pieces
    .map(p => (p.startsWith('(') && p.endsWith(')') ? p : `(${p})`))
    .reduce((out, p, i) => `${out} ${joins[i - 1]} ${p}`);
}

/** One comparison as the server cuts it. */
interface Term {
  column: string;
  op: string;
  value: string;
  text: string;
  /** Grouping parentheses left around it. */
  open: number;
  close: number;
}

function readComparison(filter: string): Term | null {
  const open = filter.length - filter.replace(/^\(+/, '').length;
  const body = filter.slice(open);
  const inner = body.replace(/\)+$/, '');
  let close = body.length - inner.length;
  for (const op of PARSING_ORDER) {
    const pad = padded(op);
    const at = find(inner, pad);
    if (at < 0) continue;
    const column = inner.slice(0, at).trim();
    let value = inner.slice(at + pad.length).trim();
    // A ")" cut off the end goes back to a value that opened it: in (1,2)
    const missing = count(value, '(') - count(value, ')');
    let text = inner.trim();
    if (!value.startsWith("'") && missing > 0) {
      value += ')'.repeat(missing);
      text += ')'.repeat(missing);
      close = Math.max(0, close - missing);
    }
    // "a not like 'x'" negates the operator
    if (!column || /\snot$/i.test(column) || /[{}]/.test(column)) return null;
    return { column, op, value, text, open, close };
  }
  return null;
}

function readTerms(
  text: string,
  terms: Term[],
  joins: Set<FilterJoin>
): boolean {
  let filter = text.trim();
  if (!filter || BETWEEN.test(filter)) return false;
  filter = wrapBare(filter);
  for (const [word, join] of LOGICAL) {
    const split = `) ${word} (`;
    for (let at; (at = find(filter, `)${word}(`)) >= 0; ) {
      filter = filter.slice(0, at) + split + filter.slice(at + word.length + 2);
    }
    const at = find(filter, split);
    if (at < 0) continue;
    if (!join) return false;
    joins.add(join);
    return (
      readTerms(`${filter.slice(0, at).trim()})`, terms, joins) &&
      readTerms(`(${filter.slice(at + split.length).trim()}`, terms, joins)
    );
  }
  if (/^not ?\(/i.test(filter)) return false;
  if (filter.startsWith('(') && filter.endsWith(')')) {
    filter = filter.slice(1, -1);
    const inner = wrapBare(filter);
    if (inner !== filter) return readTerms(inner, terms, joins);
  }
  const term = readComparison(filter);
  if (term) terms.push(term);
  return !!term;
}

/** Every comparison in a filter, or null when the server would refuse it. */
function read(
  filter: string
): { terms: Term[]; joins: Set<FilterJoin> } | null {
  const terms: Term[] = [];
  const joins = new Set<FilterJoin>();
  if (!readTerms(filter, terms, joins)) return null;
  let depth = 0;
  for (const t of terms) {
    depth += t.open - t.close;
    if (depth < 0) return null;
  }
  return depth === 0 ? { terms, joins } : null;
}

/** The text inside a literal (parseFilterValue), or null when it is no literal. */
function literal(value: string): { text: string; quoted: boolean } | null {
  for (const q of ["'", '"']) {
    const bare = value.replace(new RegExp(`^${q}+|${q}+$`, 'g'), '');
    if (q + bare + q === value) return { text: bare, quoted: true };
  }
  // Left as text: NOW(), :named, null (which is compared as the word "null").
  return !value || /^:|['"(){}]|^null$/i.test(value)
    ? null
    : { text: value, quoted: false };
}

const PARAM = /^\{([A-Za-z_]\w*)\}$/;
/** A {param} or a {lookup} the server would replace. */
const BRACES = /\{\w[^{}]*\}/;

// ----- rows -----

export function blankCondition(): FilterCondition {
  return { column: '', op: '=', value: '', values: [], param: null };
}

function toCondition(term: Term): FilterCondition | null {
  const base = {
    ...blankCondition(),
    column: term.column,
    source: term.text,
  };
  const single = (op: FilterOp, text: string): FilterCondition | null => {
    const param = PARAM.exec(text)?.[1];
    if (param) return { ...base, op, param };
    return BRACES.test(text) ? null : { ...base, op, value: text };
  };
  const { op, value } = term;
  if (op === 'IS NULL' || op === 'IS NOT NULL') {
    return value ? null : { ...base, op: op.toLowerCase() as FilterOp };
  }
  if (op === 'IN' || op === 'NOT IN') {
    if (!/^\([^()]+\)$/.test(value)) return null;
    const values = value
      .slice(1, -1)
      .split(',')
      .map(v => literal(v.trim())?.text ?? '');
    return values.every(v => v && !BRACES.test(v))
      ? { ...base, op: op.toLowerCase() as FilterOp, values }
      : null;
  }
  if (op in SCALAR_OPS) {
    const text = PARAM.test(value) ? value : literal(value)?.text;
    return text === undefined ? null : single(SCALAR_OPS[op], text);
  }
  if (op === 'LIKE') {
    const text = PARAM.test(value) ? value : literal(value)?.text;
    if (!text) return null;
    const [, before, inner, after] = /^(%?)([^%]+)(%?)$/.exec(text) ?? [];
    if (before && after) return single('contains', inner);
    if (after) return single('starts with', inner);
    if (before) return single('ends with', inner);
    return single('like', text);
  }
  // CONTAINS and friends only work on a bare value: quotes would be searched for.
  const bare = literal(value);
  return bare && !bare.quoted && !bare.text.includes('%') && op !== 'ALL'
    ? single(op.toLowerCase() as FilterOp, bare.text)
    : null;
}

/** A filter as rows, or null when rows could not say the same. */
export function parseFilter(filter: string): FilterRows | null {
  if (!filter.trim()) return { join: 'and', conditions: [] };
  const parsed = read(filter);
  if (!parsed || parsed.joins.size > 1) return null;
  const conditions: FilterCondition[] = [];
  for (const term of parsed.terms) {
    const c = toCondition(term);
    if (!c) return null;
    conditions.push(c);
  }
  return { join: [...parsed.joins][0] ?? 'and', conditions };
}

/** The column each {param} is compared with, where that can be told. */
export function paramColumns(filter: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const term of read(filter)?.terms ?? []) {
    for (const [, name] of term.value.matchAll(/\{([A-Za-z_]\w*)\}/g)) {
      out[name] ??= term.column;
    }
  }
  return out;
}

const NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/;

/** Whether a fixed value reads as what its column holds. */
export function fitsKind(value: string, kind: ValueKind): boolean {
  const v = value.trim();
  if (kind === 'integer') return /^-?\d+$/.test(v);
  if (kind === 'number') return v !== '' && Number.isFinite(Number(v));
  if (kind === 'date') return /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}.*)?$/.test(v);
  return true;
}

function quote(text: string): string {
  return text.includes("'") ? `"${text}"` : `'${text}'`;
}

/** Numbers and booleans go bare, so databases without column types get them right. */
function writeValue(value: string, kind: ValueKind): string {
  const v = value.trim();
  const numeric = kind === 'integer' || kind === 'number';
  if ((numeric || kind === 'unknown') && NUMBER.test(v)) return v;
  if (kind === 'boolean' || kind === 'unknown') {
    if (/^(true|false)$/i.test(v)) return v.toLowerCase();
  }
  return quote(value);
}

const PATTERNS: Partial<Record<FilterOp, (text: string) => string>> = {
  contains: text => `%${text}%`,
  'starts with': text => `${text}%`,
  'ends with': text => `%${text}`,
  like: text => text,
};

/** One condition as filter text. */
export function writeCondition(c: FilterCondition, kind: ValueKind): string {
  if (c.source !== undefined) return c.source;
  if (isNullOp(c.op)) return `${c.column} ${c.op}`;
  if (isListOp(c.op)) {
    const list = c.values.map(v => writeValue(v, kind)).join(',');
    return `${c.column} ${c.op} (${list})`;
  }
  const pattern = PATTERNS[c.op];
  if (pattern) {
    const text = pattern(c.param ? `{${c.param}}` : c.value);
    return `${c.column} like ${quote(text)}`;
  }
  const value = c.param ? `{${c.param}}` : writeValue(c.value, kind);
  return `${c.column} ${c.op} ${value}`;
}

export function writeFilter(
  rows: FilterRows,
  kindOf: (column: string) => ValueKind
): string {
  const parts = rows.conditions.map(c => writeCondition(c, kindOf(c.column)));
  return parts.length > 1
    ? parts.map(p => `(${p})`).join(` ${rows.join} `)
    : (parts[0] ?? '');
}

/** What the server ends up comparing: column, operator, literal(s). */
function meaning(term: Term | undefined): string {
  if (!term) return '';
  const op: string = SCALAR_OPS[term.op] ?? term.op;
  const list = op === 'IN' || op === 'NOT IN';
  const values = list ? term.value.slice(1, -1).split(',') : [term.value];
  return JSON.stringify([
    term.column,
    op,
    ...values.map(v => (PARAM.test(v) ? v : (literal(v.trim())?.text ?? v))),
  ]);
}

function intended(c: FilterCondition, kind: ValueKind): string {
  const pattern = PATTERNS[c.op];
  const fixed = isListOp(c.op)
    ? c.values
    : isNullOp(c.op)
      ? ['']
      : [c.param ? `{${c.param}}` : c.value];
  const values = fixed.map(v => {
    if (pattern) return pattern(v);
    const written = writeValue(v, kind);
    return /^['"]/.test(written) ? v : written;
  });
  return JSON.stringify([
    c.column,
    pattern ? 'LIKE' : c.op.toUpperCase(),
    ...values,
  ]);
}

/**
 * The part of an edited condition that DreamFactory cannot take, or null when
 * it reads the condition exactly as meant (alone and next to another one).
 */
export function conditionProblem(
  c: FilterCondition,
  kind: ValueKind
): string | null {
  if (c.source !== undefined) return null;
  const text = writeCondition(c, kind);
  const fixed =
    isNullOp(c.op) || c.param ? [] : isListOp(c.op) ? c.values : [c.value];
  const ok =
    !fixed.some(v => BRACES.test(v)) &&
    [text, `(${text}) and (x = 1)`].every(probe => {
      const terms = read(probe)?.terms;
      return (
        terms?.length === (probe === text ? 1 : 2) &&
        meaning(terms[0]) === intended(c, kind)
      );
    });
  return ok ? null : culprit([c.column, ...fixed].join('\n'), c.op);
}

function culprit(text: string, op: FilterOp): string {
  const found =
    BRACES.exec(text) ??
    /\)\s?(and|or|nor|xor|&&|\|\|)\s?\(/i.exec(text) ??
    (BETWEEN.test(text) ? / between /i.exec(text) : null);
  if (found) return found[0];
  const own = PATTERNS[op] ? 'LIKE' : op.toUpperCase();
  for (const other of PARSING_ORDER.slice(0, PARSING_ORDER.indexOf(own))) {
    const at = find(text, padded(other));
    if (at >= 0) return text.substr(at, padded(other).length);
  }
  return /["()]/.exec(text)?.[0] ?? text;
}

// ----- order -----

export interface SortBy {
  column: string;
  desc: boolean;
}

/**
 * An order string as columns and directions; null when it says more than that
 * (nulls last) or the server would refuse it: it cuts each part at the first
 * space, so a column with a space in its name cannot be sorted by.
 */
export function parseOrder(order: string): SortBy[] | null {
  if (!order.trim()) return [];
  const out: SortBy[] = [];
  for (const part of order.split(',')) {
    const m = /^([^\s;()]+)(?: (asc|desc))?$/i.exec(part.trim());
    if (!m) return null;
    out.push({ column: m[1], desc: m[2]?.toLowerCase() === 'desc' });
  }
  return out;
}

export function writeOrder(sorts: SortBy[]): string {
  return sorts
    .filter(s => s.column)
    .map(s => `${s.column} ${s.desc ? 'desc' : 'asc'}`)
    .join(', ');
}

export const canSortBy = (column: string) => parseOrder(column)?.length === 1;
