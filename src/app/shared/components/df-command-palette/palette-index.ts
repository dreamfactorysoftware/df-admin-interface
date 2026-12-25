import { Params } from '@angular/router';

export type PaletteKind =
  | 'page'
  | 'action'
  | 'api'
  | 'table'
  | 'column'
  | 'role'
  | 'key'
  | 'person'
  | 'mcp'
  | 'limit'
  | 'setting';

/** Something the search can open or do. */
export interface PaletteEntry {
  id: string;
  kind: PaletteKind;
  label: string;
  /** What it is, or where it lives. Shown beside the name. */
  type?: string;
  path?: string;
  query?: Params;
  /** Instead of a page: does something here. */
  run?: () => void;
  /** Instead of closing: goes on with this text, for a choice. */
  fill?: string;
  /** Other names, as good as the label: a service's name in its address. */
  names?: string[];
  /** What people call it elsewhere, comma separated. Never shown. */
  words?: string;
  /** Comes after its equals: kept by the installer, or already stopped. */
  low?: boolean;
}

/** Words of a question that say nothing about what is looked for. */
const FILLER = new Set(
  'a an the my our to for of in on is are do does did i we how what where who which can'.split(
    ' '
  )
);
const MAX_RESULTS = 14;
const MAX_PER_KIND: Partial<Record<PaletteKind, number>> = {
  page: 8,
  action: 8,
  column: 3,
};
const MAX_OTHERS = 5;
const MAX_CLOSEST = 4;

/** At equal match: records and pages, then what can be done, then settings. */
const KIND_ORDER: Record<PaletteKind, number> = {
  page: 0,
  api: 0,
  key: 0,
  role: 0,
  mcp: 0,
  person: 1,
  limit: 1,
  table: 6,
  column: 9,
  action: 7,
  setting: 20,
};

/** One form for "Keys", "key" and "API-Key". */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(word => (word.length > 3 ? word.replace(/s$/, '') : word))
    .join(' ');
}

function queryOf(text: string): string {
  const all = normalize(text);
  const words = all.split(' ').filter(word => !FILLER.has(word));
  return words.length ? words.join(' ') : all;
}

interface Indexed {
  entry: PaletteEntry;
  names: string[];
  phrases: string[];
}
const index = new WeakMap<PaletteEntry, Indexed>();

function indexed(entry: PaletteEntry): Indexed {
  let found = index.get(entry);
  if (!found) {
    found = {
      entry,
      names: [entry.label, ...(entry.names ?? [])].map(normalize),
      phrases: (entry.words ?? '').split(',').map(normalize).filter(Boolean),
    };
    index.set(entry, found);
  }
  return found;
}

const everyWordStarts = (words: string[], text: string): boolean =>
  words.every(word => ` ${text}`.includes(` ${word}`));

/** 0 when it does not match. The name itself beats its start, that beats
 *  other words for it. */
function score({ names, phrases }: Indexed, query: string): number {
  const words = query.split(' ');
  const match = names.includes(query)
    ? 100
    : names.some(name => name.startsWith(query))
      ? 80
      : names.some(name => everyWordStarts(words, name))
        ? 70
        : phrases.includes(query)
          ? // The first ones are what the page is mostly called.
            60 - phrases.indexOf(query) / 10
          : everyWordStarts(words, [...names, ...phrases].join(' '))
            ? 40
            : query.length > 2 && names.some(name => name.includes(query))
              ? 25
              : 0;
  return match;
}

/** Where it comes among the matches. */
const rank = (match: number, entry: PaletteEntry): number =>
  match - KIND_ORDER[entry.kind] - (entry.low ? 5 : 0);

export function search(
  entries: readonly PaletteEntry[],
  text: string
): PaletteEntry[] {
  const query = queryOf(text);
  if (!query) return [];
  const found = entries
    .map(entry => {
      const match = score(indexed(entry), query);
      return { entry, match, rank: rank(match, entry) };
    })
    .filter(hit => hit.match > 0)
    .sort(
      (a, b) => b.rank - a.rank || a.entry.label.length - b.entry.label.length
    );
  // Letters inside a word only count when nothing better was found.
  const strong = found.some(hit => hit.match >= 40);
  const taken = new Map<PaletteKind, number>();
  return found
    .filter(hit => !strong || hit.match >= 40)
    .filter(({ entry: { kind } }) => {
      const n = (taken.get(kind) ?? 0) + 1;
      taken.set(kind, n);
      return n <= (MAX_PER_KIND[kind] ?? MAX_OTHERS);
    })
    .slice(0, MAX_RESULTS)
    .map(hit => hit.entry);
}

/** For a search without a result: entries that share a word with it, or have
 *  one that is spelled nearly the same. */
export function closest(
  entries: readonly PaletteEntry[],
  text: string
): PaletteEntry[] {
  const words = queryOf(text)
    .split(' ')
    .filter(word => word.length > 2);
  if (!words.length) return [];
  return entries
    .map(entry => {
      const { names, phrases } = indexed(entry);
      const near = (word: string) =>
        Math.max(
          0,
          ...names.map(name => 1.2 * likeness(word, name)),
          ...phrases.map(phrase => likeness(word, phrase))
        );
      const sum = words.reduce((total, word) => total + near(word), 0);
      return {
        entry,
        score: sum / words.length - KIND_ORDER[entry.kind] / 100,
      };
    })
    .filter(hit => hit.score > 0.3)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_CLOSEST)
    .map(hit => hit.entry);
}

function likeness(word: string, text: string): number {
  return Math.max(
    0,
    ...text.split(' ').map(other => {
      if (other === word) return 1.1;
      if (other.startsWith(word)) return 1;
      if (other.length > 3 && word.startsWith(other)) {
        return (0.9 * other.length) / word.length;
      }
      if (word.length < 4 || Math.abs(word.length - other.length) > 2) return 0;
      const allowed = word.length > 6 ? 2 : 1;
      return edits(word, other) <= allowed ? 0.7 : 0;
    })
  );
}

/** Letters to add, drop, change or swap. */
function edits(a: string, b: string): number {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    rows[i] = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(
        rows[i - 1][j] + 1,
        rows[i][j - 1] + 1,
        rows[i - 1][j - 1] + same
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
      }
    }
  }
  return rows[a.length][b.length];
}

/** The page, without the state it keeps in its address. Only a table is a
 *  page of its own there. */
export function visitAddress(url: string): string {
  const [path, query] = url.split('#')[0].split('?');
  const params = new URLSearchParams(query);
  const [service, table] = [params.get('service'), params.get('table')];
  return path.endsWith('/data-explorer') && service && table
    ? `${path}?${new URLSearchParams({ service, table })}`
    : path;
}
