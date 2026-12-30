import { costsPerUse } from 'src/app/shared/rules/charged';
import { HttpClient } from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  filter,
  forkJoin,
  map,
  of,
  race,
  switchMap,
  take,
  timeout,
  timer,
} from 'rxjs';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { BASE_URL } from 'src/app/shared/constants/urls';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import {
  HandedOver,
  changesDoor,
  draftDoor,
  networkDoor,
  rulesDoor,
  signOnDoor,
} from 'src/app/shared/shell/doors';
import {
  DfWhoReadsService,
  type AskWhoReads,
} from 'src/app/shared/access/who-reads.service';
import { sayOf } from 'src/app/shared/rules/say';
import type { Reader, Reading } from 'src/app/shared/shell/line-readers';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
import {
  normalize,
  type PaletteEntry,
} from 'src/app/shared/shell/palette/palette-index';
import { PaletteRecordsService } from 'src/app/shared/shell/palette/palette-records.service';
import {
  readersSentence,
  tablesAsked,
} from 'src/app/shared/shell/palette/table-question';
import { ROUTES } from 'src/app/shared/types/routes';
import { agentAnswer, answersOf } from './answer-question';
import { Asked, changesAsked, isQuestion, meaningAsked } from './read-question';
import {
  ColumnName,
  Names,
  ReadLine,
  mayNameColumns,
  readText,
} from './read-text';

/** Lists of tables that are read for the names in a sentence. */
const MOST_APIS = 40;
const WAIT_MS = 4_000;
/** The page that a text leads to waits longer than the line, which answers
 *  while somebody types. */
export const PATIENT_MS = 20_000;

/** The names this server has, once its tables are known. */
export function namesOf(rules: DfRulesService): Names {
  const book = rules.book();
  const roles = book?.facts.sheet.roles ?? [];
  return {
    apis: (book?.apis ?? []).map(api => ({
      name: api.name,
      label: api.label,
      kind: api.kind,
      tables: book?.tables(api).names ?? [],
    })),
    callers: roles.flatMap(role =>
      role.callers.map(({ id, name }) => ({ id, name, role: role.id }))
    ),
    roles: roles.map(({ id, name }) => ({ id, name })),
  };
}

/** Reads the lists of tables that nobody has read yet, and waits for them,
 *  but not for one that does not come. */
export function knownNames(
  rules: DfRulesService,
  injector: Injector,
  /** An API that was just made: the rules may not know it yet. */
  fresh: string | null = null,
  /** There is no text that could name another one. */
  alone = false
): Observable<Names> {
  const book$ = toObservable(rules.book, { injector }).pipe(
    filter(book => !fresh || !!book?.api(fresh))
  );
  const failed$ = toObservable(rules.state, { injector }).pipe(
    filter(state => state === 'failed'),
    map(() => null)
  );
  const lists$ = book$.pipe(
    filter(Boolean),
    take(1),
    switchMap(first => {
      const apis = first.apis
        // Listing the tables of some costs money: a person asks for that.
        .filter(api => api.kind === 'tables' && api.on && !costsPerUse(api))
        .filter(({ name }) => !alone || name === fresh)
        .slice(0, MOST_APIS);
      for (const api of apis) {
        if (first.tables(api).state === 'unread') rules.readTables(api);
      }
      return book$.pipe(
        filter(
          book =>
            !!book &&
            apis.every(api =>
              ['ready', 'failed'].includes(book.tables(api).state)
            )
        ),
        map(() => null)
      );
    })
  );
  return race(lists$, failed$, timer(fresh ? 2 * WAIT_MS : WAIT_MS)).pipe(
    take(1),
    map(() => namesOf(rules))
  );
}

/** Another server to be called, or a group of people: each has its page. */
function doorFor(
  { network, group }: ReadLine,
  may: DfMayOpenService,
  handed: HandedOver,
  router: Router,
  t: (key: string, params?: Record<string, unknown>) => string
): Reading | null | undefined {
  if (network) {
    const { path, query } = networkDoor(network.type);
    if (!may.mayOpen(path)) return null;
    return {
      as: t('line.asNetwork'),
      words: [{ text: network.host, as: t('took.server') }],
      unknown: [],
      entries: [
        {
          id: 'line-network',
          kind: 'answer',
          label: t('line.network', { host: network.host }),
          run: () => {
            handed.give('network', network);
            void router.navigate([path], { queryParams: query });
          },
        },
      ],
    };
  }
  if (group) {
    const door = signOnDoor();
    if (!may.mayOpen(door.path)) return null;
    return {
      as: t('line.asGroup'),
      words: [{ text: group, as: t('took.group') }],
      unknown: [],
      entries: [
        {
          id: 'line-group',
          kind: 'answer',
          label: t('line.group', { name: group }),
          ...door,
        },
      ],
    };
  }
  return undefined;
}

/** Tables whose columns are asked for by name. */
const MOST_TABLES = 5;

/** The same names with those of columns, where a text says something about
 *  them: a word in it that is none of the names, or one like "without". No row
 *  is read. */
export function withColumns(
  text: string,
  names: Names,
  rules: DfRulesService,
  injector: Injector,
  wait = WAIT_MS
): Observable<Names> {
  const lines = readText(text, names).filter(
    ({ asks, kind }) => asks.length || kind === 'unknown'
  );
  const covers = !!rules.book()?.facts.values;
  const ofRows = lines.some(({ asks }) => asks.some(({ rows }) => rows.length));
  if (
    !ofRows &&
    (!covers ||
      !lines.some(({ unknown }) => unknown.length || mayNameColumns(text)))
  ) {
    return of(names);
  }
  const named = lines.flatMap(({ asks }) =>
    asks.flatMap(({ places }) =>
      places.flatMap(({ apis, table }) =>
        table === null ? [] : apis.map(api => ({ api, table }))
      )
    )
  );
  const listed$ = covers
    ? injector.get(DfDataMaskingApiService).columns(undefined, silent())
    : of([]);
  return listed$.pipe(
    timeout(wait),
    catchError(() => of([])),
    map(all =>
      all.map(
        ({ service, table, column }): ColumnName => ({
          api: service,
          table,
          name: column,
        })
      )
    ),
    switchMap(known => {
      const http = injector.get(HttpClient);
      const isKnown = ({ api, table }: { api: string; table: string }) =>
        known.some(one => one.api === api && one.table === table);
      // A column can be newer than what the list knows of its table.
      const open = readText(text, { ...names, columns: known }).some(
        ({ asks, unknown }) => asks.length && unknown.length
      );
      const asked = named
        .filter(one => open || !isKnown(one))
        .slice(0, MOST_TABLES);
      if (!asked.length) return of({ ...names, columns: known });
      return forkJoin(
        asked.map(({ api, table }) =>
          costsPerUse(rules.book()?.api(api) ?? { type: '' })
            ? of(null)
            : http
                .get<{
                  field?: Array<{ name: string }>;
                }>(`${BASE_URL}/${api}/_schema/${encodeURIComponent(table)}`, {
                  context: silent(),
                })
                .pipe(
                  timeout(wait),
                  map(({ field = [] }) =>
                    field.map(({ name }): ColumnName => ({ api, table, name }))
                  ),
                  catchError(() => of(null))
                )
        )
      ).pipe(
        map(read => ({
          ...names,
          columns: [
            ...known,
            ...read
              .flatMap(one => one ?? [])
              .filter(
                one =>
                  !known.some(
                    ({ api, table, name }) =>
                      api === one.api &&
                      table === one.table &&
                      name === one.name
                  )
              ),
          ],
          unseen: asked
            .filter((_, i) => !read[i])
            .map(({ api, table }) => `${api}.${table}`),
        }))
      );
    })
  );
}

/** What the panel under the line says about a text. */
export function readingOf(
  lines: readonly ReadLine[],
  t: (key: string, params?: Record<string, unknown>) => string,
  open: () => void,
  /** What is known to a question. */
  answers: PaletteEntry[] = []
): Reading | null {
  if (lines.length === 1 && lines[0].kind === 'question') {
    return questionReading(lines[0], t, answers);
  }
  const useful = lines.filter(({ kind }) => kind !== 'unknown');
  // Words that say nothing to this reader are for the search.
  if (!useful.length) return null;
  const [line] = lines;
  const single = lines.length === 1;
  const label = !single
    ? t('line.lines', { n: lines.length })
    : line.kind === 'vague'
      ? t('line.choose')
      : line.connection
        ? t('line.connect')
        : line.kind === 'rule'
          ? t('line.draft')
          : t('line.answer');
  return {
    as: single && line.connection ? t('line.asConnection') : t('line.asRule'),
    words: single
      ? line.words
          .filter(({ as }) => as !== 'filler')
          .map(({ text, as }) => ({ text, as: t(`took.${as}`) }))
      : [],
    unknown: [...new Set(lines.flatMap(({ unknown }) => unknown))],
    entries: [{ id: 'line-draft', kind: 'answer', label, run: open }],
    form: draftDoor(),
  };
}

/** It has an answer or it is for the search, and never a draft. */
function questionReading(
  { words, about, unknown, rows: ofRows = [] }: ReadLine,
  t: (key: string) => string,
  entries: PaletteEntry[]
): Reading | null {
  if (!entries.length) return null;
  const kinds = ['caller', 'role', 'table', 'api'];
  return {
    as: t('line.asQuestion'),
    words: words
      .filter(({ as }) => kinds.includes(as))
      .map(({ text, as }) => ({ text, as: t(`took.${as}`) })),
    // Only where the answer is about less than was asked.
    unknown: about?.places.length ? ofRows : unknown,
    entries,
  };
}

const CATALOG = `/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`;
const ACTIVITY = `/${ROUTES.ACTIVITY}`;
const OF_ADMINS = /\b(?:i|we|me|admins?|administrators?)\b/i;

/** What happened, and what a column means, stand on pages of their own. */
function pageFor(
  text: string,
  may: DfMayOpenService,
  t: (key: string, params?: Record<string, unknown>) => string
): PaletteEntry | null {
  const asked: Asked | null = changesAsked(text);
  if (asked && may.mayOpen(ACTIVITY)) {
    const { since, until, words } = asked;
    return {
      id: 'line-changes',
      kind: 'answer',
      label: t('line.changes', { when: words }).trim(),
      ...changesDoor({
        ...(since && { since: since.toISOString() }),
        ...(until && { until: until.toISOString() }),
      }),
    };
  }
  return isQuestion(text) && meaningAsked(text) && may.mayOpen(CATALOG)
    ? {
        id: 'line-meanings',
        kind: 'answer',
        label: t('line.meanings'),
        path: CATALOG,
      }
    : null;
}

/** A sentence, a ticket, several lines, a connection string: it opens a draft
 *  and changes nothing. A question: the answer. */
export const readRequest: Reader = {
  read: text => {
    const rules = inject(DfRulesService);
    const injector = inject(Injector);
    const transloco = inject(TranslocoService);
    const router = inject(Router);
    const handed = inject(HandedOver);
    const may = inject(DfMayOpenService);
    const records = inject(PaletteRecordsService);
    const t = (key: string, params?: Record<string, unknown>) =>
      transloco.translate(`draft.${key}`, params);
    const texts$ = forkJoin(
      ['draft', 'rules'].map(scope =>
        transloco.load(`${scope}/${transloco.getActiveLang()}`).pipe(take(1))
      )
    );
    const open = () => {
      handed.give('request', text);
      const { path, query } = draftDoor({ from: 'request' });
      void router.navigate([path], {
        // The same page again, with another text.
        queryParams: { ...query, n: router.url.includes('n=1') ? '2' : '1' },
      });
    };
    const answers = (line: ReadLine): Observable<PaletteEntry[]> => {
      const { about } = line;
      const book = rules.book();
      if (!about || !book) return of([]);
      const say = sayOf(transloco);
      const said = ` ${normalize(text)} `;
      const agent = about.who.length
        ? undefined
        : records
            .services()
            .find(
              ({ type, name, label }) =>
                type === 'mcp' &&
                [name, label ?? '']
                  .map(normalize)
                  .some(own => own && said.includes(` ${own} `))
            );
      const tables = about.places.flatMap(({ table, apis }) =>
        table === null
          ? []
          : apis.map(service => ({
              service,
              api: book.api(service)?.label ?? service,
              table,
            }))
      );
      const reads = about.verbs.length === 1 && about.verbs[0] === 'read';
      const found =
        agent && reads
          ? []
          : answersOf(about, {
              book,
              say,
              full: may.who() === 'admin',
              admins: OF_ADMINS.test(text),
            });
      if (
        found.length ||
        !reads ||
        !tables.length ||
        // The search answers this one itself.
        (!agent && tablesAsked(text, tables).length)
      ) {
        return of(found);
      }
      return injector
        .get(DfWhoReadsService)
        .all()
        .pipe(
          map((whoReads: AskWhoReads) =>
            tables.map((table): PaletteEntry => {
              const readers = whoReads(table.service, table.table);
              return agent
                ? agentAnswer(
                    agent.label || agent.name,
                    readers,
                    table.api,
                    say
                  )
                : {
                    id: `line-readers-${table.service}-${table.table}`,
                    kind: 'answer',
                    label: readersSentence(readers, table),
                    type: t('line.toRule'),
                    ...rulesDoor({ api: table.service, table: table.table }),
                  };
            })
          )
        );
    };
    return texts$.pipe(
      switchMap(() => {
        const page = text.includes('\n') ? null : pageFor(text, may, t);
        if (page) {
          return of({
            as: t('line.asQuestion'),
            words: [],
            unknown: [],
            entries: [page],
          });
        }
        // Another server is none of the names here: nothing to wait for.
        const nobody = { apis: [], callers: [], roles: [] };
        const [other, ...more] = readText(text, nobody);
        if (other?.kind === 'network' && !more.length) {
          return of(doorFor(other, may, handed, router, t) ?? null);
        }
        return knownNames(rules, injector).pipe(
          switchMap(names => withColumns(text, names, rules, injector)),
          switchMap(names => {
            const lines = readText(text, names);
            if (!lines.length) return of(null);
            const [line] = lines;
            const door =
              lines.length === 1
                ? doorFor(line, may, handed, router, t)
                : undefined;
            if (door !== undefined) return of(door);
            return (
              lines.length === 1 && line.kind === 'question'
                ? answers(line)
                : of([])
            ).pipe(map(found => readingOf(lines, t, open, found)));
          })
        );
      })
    );
  },
};
