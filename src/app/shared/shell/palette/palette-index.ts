import { Params } from '@angular/router';

export type PaletteKind =
  /** A sentence, on top of what was found. */
  | 'answer'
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
  /** The name of the record it stops or deletes. Then it needs that name or a
   *  verb of its own, and no word that keys or APIs have in common. */
  careful?: string;
  /** The record whose name brings it along, on the line below it. */
  under?: string;
  /** Its label where the line says the name already. */
  short?: string;
  /** On the same line: what is done to it most. */
  beside?: PaletteEntry;
  /** Place among what matches equally well, such as what a key offers. */
  order?: number;
}

/** Words of a question that say nothing about what is looked for. */
const FILLER = new Set(
  'a an the my our to for of in on is are do does did i we how what where who which can could may should would does has have was were there any'.split(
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
  answer: 0,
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

/** A match of the first letters of a word only. */
const BEGINS = 30;

/** A word for a page is meant before a column that happens to be called so. */
const COLUMN_LATER = 40;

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
  /** How the thing to be careful with is asked for. */
  verbs: string[];
}
const index = new WeakMap<PaletteEntry, Indexed>();

function indexed(entry: PaletteEntry): Indexed {
  let found = index.get(entry);
  if (!found) {
    const phrases = (entry.words ?? '')
      .split(',')
      .map(normalize)
      .filter(Boolean);
    found = {
      entry,
      names: [entry.label, ...(entry.names ?? [])].map(normalize),
      phrases,
      verbs: [normalize(entry.label), ...phrases].map(
        phrase => phrase.split(' ')[0]
      ),
    };
    index.set(entry, found);
  }
  return found;
}

const everyWordStarts = (words: string[], text: string): boolean =>
  words.every(word => ` ${text}`.includes(` ${word}`));

/** Only the first letters of a longer word in the name. */
const beginsOnly = (label: string, query: string): boolean => {
  const name = ` ${normalize(label)} `;
  return name.includes(` ${query}`) && !name.includes(` ${query} `);
};

/** Whether somebody means it, where it is one to be careful with. */
function isMeant({ entry, verbs }: Indexed, query: string): boolean {
  if (entry.careful === undefined) return true;
  const name = normalize(entry.careful);
  return (
    (!!name && ` ${query} `.includes(` ${name} `)) ||
    query
      .split(' ')
      .some(word => word.length > 2 && verbs.some(v => v.startsWith(word)))
  );
}

/** 0 when it does not match. The name itself beats its start, that beats
 *  other words for it. */
function score(item: Indexed, query: string): number {
  if (!isMeant(item, query)) return 0;
  const { names, phrases } = item;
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
            ? words.every(word =>
                [...names, ...phrases].some(text =>
                  ` ${text} `.includes(` ${word} `)
                )
              )
              ? 40
              : BEGINS
            : query.length > 2 && names.some(name => name.includes(query))
              ? 25
              : 0;
  return match;
}

/** Where it comes among the matches. */
const rank = (match: number, entry: PaletteEntry): number =>
  match -
  KIND_ORDER[entry.kind] -
  (entry.kind === 'column' ? COLUMN_LATER : 0) -
  (entry.low ? 5 : 0);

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
      (a, b) =>
        b.rank - a.rank ||
        (a.entry.order ?? 0) - (b.entry.order ?? 0) ||
        a.entry.label.length - b.entry.label.length
    );
  // Letters inside a word only count when nothing better was found, and the
  // beginning of another word not where one is called just that: "apps" is no
  // "Appeal".
  const least = found.some(
    ({ match, entry }) =>
      entry.kind === 'page' && (match === 100 || (match >= 59 && match <= 60))
  )
    ? 40
    : found.some(hit => hit.match >= BEGINS)
      ? BEGINS
      : 0;
  const taken = new Map<PaletteKind, number>();
  const shown = found
    .filter(({ match, entry: { label } }) =>
      least === 40 ? match >= 40 && !beginsOnly(label, query) : match >= least
    )
    .filter(({ entry: { kind } }) => {
      const n = (taken.get(kind) ?? 0) + 1;
      taken.set(kind, n);
      return n <= (MAX_PER_KIND[kind] ?? MAX_OTHERS);
    })
    .slice(0, MAX_RESULTS);
  const along = new Map(
    entries.flatMap(entry =>
      entry.under ? [[entry.under, entry] as const] : []
    )
  );
  const listed = new Set<PaletteEntry>();
  for (const { entry, match } of shown) {
    listed.add(entry);
    // Not for a word that every one of them answers to, such as "key".
    const below = along.get(entry.id);
    if (below && (match >= 70 || match < BEGINS)) listed.add(below);
  }
  return [...listed].slice(0, MAX_RESULTS);
}

/** Of a list that is there already: those with every word in their name. */
export function narrow(
  entries: readonly PaletteEntry[],
  text: string
): PaletteEntry[] {
  const words = normalize(text).split(' ');
  return entries.filter(entry =>
    words.every(word => indexed(entry).names.some(name => name.includes(word)))
  );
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
    .filter(
      entry =>
        entry.careful === undefined ||
        words.some(word =>
          indexed(entry).verbs.some(verb => likeness(word, verb) > 0)
        )
    )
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
