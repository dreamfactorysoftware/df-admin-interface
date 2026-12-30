/** Conditions of an endpoint: what the editor shows, and what the server reads. */
export type FilterOperator =
  | '='
  | '!='
  | '>'
  | '>='
  | '<'
  | '<='
  | 'like'
  | 'starts'
  | 'ends'
  | 'null'
  | 'notNull';

export interface FilterRule {
  field: string;
  operator: FilterOperator;
  value: string;
  /** A condition that the editor has no fields for; it stays as it is. */
  raw?: string;
}

export const needsValue = (operator: FilterOperator): boolean =>
  operator !== 'null' && operator !== 'notNull';

/** The outermost parentheses belong together: "(a) AND (b)" has none. */
function unwrap(text: string): string {
  let inner = text.trim();
  while (inner.startsWith('(') && closing(inner) === inner.length - 1) {
    inner = inner.slice(1, -1).trim();
  }
  return inner;
}

/** Walks over a filter; what stands in quotes says nothing about it. */
function walk(
  text: string,
  at: (index: number, depth: number) => boolean | void
): void {
  let quote = '';
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quote) {
      // A doubled quote opens again at once.
      if (char === quote) quote = '';
      continue;
    }
    if (char === "'" || char === '"') quote = char;
    if (char === ')') depth--;
    if (at(i, depth)) return;
    if (char === '(') depth++;
  }
}

function closing(text: string): number {
  let found = -1;
  walk(text, (i, depth) => {
    if (text[i] === ')' && depth === 0) {
      found = i;
      return true;
    }
    return false;
  });
  return found;
}

/** The conditions that all have to hold; one part where it is not that. */
function parts(filter: string): string[] {
  const text = unwrap(filter);
  const found: string[] = [];
  let from = 0;
  let either = false;
  walk(text, (i, depth) => {
    if (depth > 0 || i < from || !/[\s)]/.test(text[i - 1] ?? '')) return;
    const rest = text.slice(i);
    if (/^or[\s(]/i.test(rest)) either = true;
    if (/^and[\s(]/i.test(rest)) {
      found.push(text.slice(from, i));
      from = i + 3;
    }
  });
  if (either) return [text];
  return [...found, text.slice(from)].map(unwrap).filter(Boolean);
}

const FIELD = '([A-Za-z0-9_]+)';
const NULLS = new RegExp(`^${FIELD}\\s+is\\s+(not\\s+)?null$`, 'i');
const LIKE = new RegExp(`^${FIELD}\\s+like\\s+(.+)$`, 'is');
const COMPARED = new RegExp(`^${FIELD}\\s*(>=|<=|!=|<>|=|>|<)\\s*(.+)$`, 's');

/** The value without its quotes; null where more than one value stands there. */
function valueOf(text: string): string | null {
  const given = text.trim();
  const quote = given[0];
  if (quote !== "'" && quote !== '"')
    return /[\s()'"]/.test(given) ? null : given;
  const inner = given.slice(1, -1);
  const twice = quote + quote;
  return given.length > 1 &&
    given.endsWith(quote) &&
    !inner.split(twice).join('').includes(quote)
    ? inner.split(twice).join(quote)
    : null;
}

function ruleOf(part: string): FilterRule {
  const raw: FilterRule = { field: '', operator: '=', value: '', raw: part };
  const nulls = NULLS.exec(part);
  if (nulls) {
    const operator = nulls[2] ? 'notNull' : 'null';
    return { field: nulls[1], operator, value: '' };
  }
  const like = LIKE.exec(part);
  if (like) {
    const value = valueOf(like[2]);
    const shape = /^(%?)([^%]+)(%?)$/s.exec(value ?? '');
    if (!shape || !(shape[1] || shape[3])) return raw;
    const operator = !shape[1] ? 'starts' : !shape[3] ? 'ends' : 'like';
    return { field: like[1], operator, value: shape[2] };
  }
  const compared = COMPARED.exec(part);
  const value = compared && valueOf(compared[3]);
  if (!compared || value === null) return raw;
  const sign = compared[2] === '<>' ? '!=' : compared[2];
  return {
    field: compared[1],
    operator: sign as FilterOperator,
    value: value as string,
  };
}

/** Nothing of a saved filter is left out: what the editor cannot show in
 *  fields comes as `raw`. */
export function parseFilter(filter: string): FilterRule[] {
  return parts(filter).map(ruleOf);
}

const NUMBER = /^-?\d+(\.\d+)?$/;
const quoted = (value: string) => `'${value.replace(/'/g, "''")}'`;

/** `typeOf`: the type of a column as far as it is known, "string varchar". */
export function buildFilter(
  rules: FilterRule[],
  typeOf: (field: string) => string
): string {
  const written = rules
    .filter(
      ({ field, value, operator, raw }) =>
        raw || (field && (value !== '' || !needsValue(operator)))
    )
    .map(({ field, operator, value, raw }) => {
      if (raw) return raw;
      switch (operator) {
        case 'null':
          return `${field} IS NULL`;
        case 'notNull':
          return `${field} IS NOT NULL`;
        case 'like':
          return `${field} like ${quoted(`%${value}%`)}`;
        case 'starts':
          return `${field} like ${quoted(`${value}%`)}`;
        case 'ends':
          return `${field} like ${quoted(`%${value}`)}`;
      }
      const type = typeOf(field);
      // "007" in a column of text is not the number 7.
      const words = /string|text|char|clob|uuid|date|time/i.test(type);
      const plain = isNumeric(type) || (!words && NUMBER.test(value));
      return `${field} ${operator} ${plain ? value : quoted(value)}`;
    });
  return written.length === 1
    ? written[0]
    : written.map(one => `(${one})`).join(' AND ');
}

export const isNumeric = (type: string): boolean =>
  /int|float|double|decimal|numeric|number|real|serial|money|\bid\b/i.test(
    type
  );
