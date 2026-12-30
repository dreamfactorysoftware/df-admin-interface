import { Injector, inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { TranslocoService } from '@ngneat/transloco';
import { filter, map, of, race, switchMap, take, timer } from 'rxjs';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import type { RuleBook } from 'src/app/shared/rules/rule-book';
import { columnsDoor, rulesDoor } from 'src/app/shared/shell/doors';
import type { Reader, Reading } from 'src/app/shared/shell/line-readers';
import type { PaletteEntry } from 'src/app/shared/shell/palette/palette-index';

type Say = (key: string, params?: Record<string, unknown>) => string;

/** More than so many places is not an answer; the search has them all. */
const MOST = 5;
const WAIT_MS = 4_000;
const FEWEST_LETTERS = 3;

const plain = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');

/** The two questions a table of rules is asked most, in the words of
 *  whoever asks. */
function onlyOf(text: string): 'personal' | 'broken' | null {
  const words = plain(text).replace(/^(only|show|show only|just) /, '');
  if (/^(real )?personal( data| values)?$/.test(words)) return 'personal';
  return /^(broken|failing|what is broken)$/.test(words) ? 'broken' : null;
}

/** Whoever has this name; the whole name before its beginnings. */
function named<T>(
  all: readonly T[],
  names: (one: T) => string[],
  asked: string
): T[] {
  const begins = all.filter(one =>
    names(one).some(name => plain(name).startsWith(asked))
  );
  const exact = begins.filter(one =>
    names(one).some(name => plain(name) === asked)
  );
  return exact.length ? exact : begins;
}

/** Two names beside each other, in either order: somebody and a table. The
 *  words have to be used up by the two, else it is a sentence. */
function readPair(text: string, book: RuleBook, say: Say): Reading | null {
  const words = text.trim().split(/\s+/);
  const asked = words.map(plain);
  const seats = book.seats.flatMap(({ who, role, callers }) => [
    ...callers.map(({ id, name }) => ({ id, name, role: false })),
    ...(callers.some(({ name }) => plain(name) === plain(role.name))
      ? []
      : [{ id: who, name: role.name, role: true }]),
  ]);
  const tables = book.apis.flatMap(api =>
    book.tables(api).names.map(table => ({ api, table }))
  );
  for (let at = 1; at < words.length; at++) {
    const halves = [
      [asked.slice(0, at).join(' '), asked.slice(at).join(' ')],
      [asked.slice(at).join(' '), asked.slice(0, at).join(' ')],
    ];
    for (const [i, [somebody, something]] of halves.entries()) {
      if (Math.min(somebody.length, something.length) < FEWEST_LETTERS) {
        continue;
      }
      const who = named(seats, one => [one.name], somebody);
      const what = named(tables, one => [one.table], something);
      const n = who.length * what.length;
      if (!n || n > MOST) continue;
      const said = [words.slice(0, at), words.slice(at)].map(half =>
        half.join(' ')
      );
      const as = [
        say(`rules.line.${who.every(({ role }) => role) ? 'role' : 'caller'}`),
        say('rules.line.table'),
      ];
      return {
        as: 'rules.line.as',
        words: [
          { text: said[0], as: as[i] },
          { text: said[1], as: as[1 - i] },
        ],
        unknown: [],
        entries: who.flatMap(({ id, name }) =>
          what.map(({ api, table }) => ({
            id: `line-pair-${id}-${api.name}-${table}`,
            kind: 'answer' as const,
            label: say('rules.line.pair', { who: name, table }),
            type: api.label,
            ...columnsDoor({ caller: id, api: api.name, table }),
          }))
        ),
      };
    }
  }
  return null;
}

/**
 * The name of a table, a caller, a role or an API: the table of rules opens at
 * that place. Only names that begin with what stands there count, and only
 * tables whose list was read already; nothing is asked for a key stroke.
 */
export function readFilterText(
  text: string,
  book: RuleBook,
  say: Say
): Reading | null {
  const asked = plain(text);
  const as = 'rules.line.as';
  const only = onlyOf(asked);
  if (only) {
    if (only === 'personal' && !book.facts.values) return null;
    const label = say(`rules.filter.${only}`);
    return {
      as,
      words: [{ text: text.trim(), as: label }],
      unknown: [],
      entries: [
        {
          id: `line-only-${only}`,
          kind: 'answer',
          label,
          ...rulesDoor({ only }),
        },
      ],
    };
  }
  if (asked.length < FEWEST_LETTERS) return null;

  const found: Array<{
    exact: boolean;
    what: string;
    apart: string;
    entry: PaletteEntry;
  }> = [];
  const add = (
    what: 'table' | 'caller' | 'role' | 'api',
    names: string[],
    id: string,
    label: string,
    door: ReturnType<typeof rulesDoor>,
    /** Tells two of one name apart. */
    apart = ''
  ) => {
    const fits = names.map(plain).filter(name => name.startsWith(asked));
    if (!fits.length) return;
    found.push({
      exact: fits.includes(asked),
      what: say(`rules.line.${what}`),
      apart,
      entry: { id: `line-${what}-${id}`, kind: 'answer', label, ...door },
    });
  };
  for (const api of book.apis) {
    add(
      'api',
      [api.name, api.label],
      api.name,
      say('rules.line.whoCalls', { what: api.label }),
      rulesDoor({ api: api.name })
    );
    for (const table of book.tables(api).names) {
      add(
        'table',
        [table],
        `${api.name}-${table}`,
        say('rules.line.whoReads', { table, api: api.label }),
        rulesDoor({ api: api.name, table })
      );
    }
  }
  for (const { who, role, callers } of book.seats) {
    for (const { id, name } of callers) {
      add(
        'caller',
        [name],
        id,
        say('rules.line.whatGets', { who: name }),
        rulesDoor({ caller: id }),
        role.name
      );
    }
    // The caller and its role have the same rights: one line says it.
    if (callers.some(({ name }) => plain(name) === plain(role.name))) continue;
    add(
      'role',
      [role.name],
      who,
      say('rules.line.whatGets', { who: role.name }),
      rulesDoor({ caller: who })
    );
  }

  const exact = found.filter(one => one.exact);
  const best = exact.length ? exact : found;
  if (!best.length) return readPair(text, book, say);
  if (best.length > MOST) return null;
  return {
    as,
    words: [
      {
        text: text.trim(),
        as: [...new Set(best.map(({ what }) => what))].join(', '),
      },
    ],
    unknown: [],
    entries: best.map(({ entry, apart }) =>
      apart &&
      best.some(one => one.entry !== entry && one.entry.label === entry.label)
        ? { ...entry, type: apart }
        : entry
    ),
  };
}

export const readFilter: Reader = {
  read(text) {
    const [rules, transloco, injector] = [
      inject(DfRulesService),
      inject(TranslocoService),
      inject(Injector),
    ];
    const book$ = toObservable(rules.book, { injector }).pipe(
      filter((book): book is RuleBook => !!book)
    );
    return race(book$, timer(WAIT_MS).pipe(map(() => null))).pipe(
      take(1),
      switchMap(book =>
        book
          ? transloco
              .selectTranslation(`rules/${transloco.getActiveLang()}`)
              .pipe(
                take(1),
                map(() =>
                  readFilterText(text, book, (key, params) =>
                    transloco.translate(key, params)
                  )
                )
              )
          : of(null)
      )
    );
  },
};
