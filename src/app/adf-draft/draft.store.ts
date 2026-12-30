import { HttpClient } from '@angular/common/http';
import {
  DestroyRef,
  Injectable,
  computed,
  inject,
  signal,
} from '@angular/core';
import {
  takeUntilDestroyed,
  toObservable,
  toSignal,
} from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Observable,
  catchError,
  debounceTime,
  distinctUntilChanged,
  filter,
  finalize,
  forkJoin,
  map,
  of,
  switchMap,
  tap,
  throwError,
} from 'rxjs';
import { serviceKindOf } from 'src/app/adf-mcp/mcp-catalog';
import { DfDataMaskingApiService } from 'src/app/adf-data-masking/data-masking-api.service';
import { toServiceName } from 'src/app/adf-services/df-service-details/service-config';
import { freeName, nameTaken } from 'src/app/shared/access/give-access.logic';
import {
  DfPersonalColumnsService,
  LookedAt,
} from 'src/app/shared/access/df-personal-columns.service';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { DfPeopleService } from 'src/app/shared/rules/people.service';
import { DfRulesService } from 'src/app/shared/rules/df-rules.service';
import type { Api, Limit, Verb } from 'src/app/shared/rules/rules.types';
import { DfMayOpenService } from 'src/app/shared/shell/may-open.service';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { VERBATIM_KEYS, silent } from 'src/app/shared/utilities/http-contexts';
import { costsPerUse } from 'src/app/shared/rules/charged';
import {
  CallerColumn,
  SaidColumn,
  SaidLater,
  listOf,
  tableColumn,
} from 'src/app/shared/access/caller-columns';
import type { Way } from 'src/app/shared/access/what-arrives';
import { CallerColumnsService } from 'src/app/shared/rules/caller-columns.service';
import {
  CallerIs,
  DraftCaller,
  DraftColumn,
  Known,
  RoleLine,
  RowFilter,
  accessFrom,
  apisIn,
  bodyOf,
  callsChanged,
  changedIn,
  choosesIn,
  chosenWay,
  columnPlace,
  columnsFor,
  emptyAccess,
  gets,
  getsSomething,
  apisOf,
  isComplete,
  isWhole,
  newCaller,
  placeOf,
  roleRef,
  tablesOf,
  withCall,
  withVerbs,
} from './draft-model';
import type { SheetNote } from './sheet-notes';
import { neededBy } from './needed-columns';
import { namesOf } from './line/read-request';
import type { Ask, AskedColumn, AskedRows, Names } from './line/read-text';
import {
  DRAFT_URL,
  DraftCheck,
  SCAN_CHANGED,
  SaveDraftService,
  Saved,
  ScanChanged,
} from './save-draft';
import {
  Closed,
  KeptAnswer,
  Prepared,
  RoleNow,
  callersIn,
  closedOf,
  preparedOf,
  rolesIn,
} from './prepared';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';

/** What is known of the server covering personal data. `lost`: it could not be
 *  read. `unseen`: not for this person. */
export type Coverage = 'reading' | 'covers' | 'none' | 'lost' | 'unseen';

/** What keeps a draft from going live, the first of it. `change`: it says what
 *  is in force already. `wait`: the server is still being asked. */
export type Missing =
  | 'unclear'
  | 'name'
  | 'nameAndTable'
  | 'taken'
  | 'table'
  /** An AI agent has no tools for one of the APIs. */
  | 'noTools'
  /** Which rows of a table are meant. */
  | 'rows'
  | 'change'
  | 'coverage'
  /** Personal data as stored, and nobody has said why. */
  | 'why'
  | 'check'
  | 'wait';

/** What a scan says about a table. `cost`: nobody has looked, and looking
 *  costs money. */
export type Look =
  | { state: 'reading' | 'failed' | 'cost' }
  | { state: 'ready'; columns: DraftColumn[] };

export interface Person {
  name: string;
  email: string;
}

/** A table of a name that several APIs have. */
export interface Unclear {
  ref: number;
  table: string;
  apis: string[];
  verbs: Verb[];
  /** What was said about its rows. */
  rows?: readonly AskedRows[];
}

/** Something that was said about rows and waits for a person: what it means,
 *  or which table it is of. */
export interface OpenRows {
  ref: number;
  /** Null: no API was named. */
  api: string | null;
  /** Null: a table that is given goes by it. */
  table: string | null;
  text: string;
  /** Of one without a table. */
  rows?: AskedRows;
  /** Tables that were given with it, `api.table`. */
  used?: readonly string[];
  /** It was understood, and there is a condition on the same column: what
   *  stands there when the new one takes its place. */
  instead?: readonly RowFilter[];
}

/** What a person put into a draft; everything else is read again. */
export interface DraftSaved {
  callers: readonly DraftCaller[];
  unclear: readonly Unclear[];
  openRows?: readonly OpenRows[];
  prepared?: Prepared | null;
  receiver: Person;
  decider: Person;
  whatFor: string;
}

const PAUSE_MS = 400;
/** Tables of a draft whose columns are read before anybody opens them. */
const MOST_READ = 25;
const MOST_LETTERS = 40;
const NOBODY: Person = { name: '', email: '' };

/** The draft of one page: who gets what, before any of it is saved. */
@Injectable()
export class DraftStore {
  private http = inject(HttpClient);
  private paid = inject(DfPaidReadsService);
  private masking = inject(DfDataMaskingApiService);
  private personal = inject(DfPersonalColumnsService);
  private people = inject(DfPeopleService);
  private saving = inject(SaveDraftService);
  private destroyRef = inject(DestroyRef);
  readonly rules = inject(DfRulesService);
  private may = inject(DfMayOpenService);
  private callerColumns = inject(CallerColumnsService);
  private environment = toSignal(
    inject(DfSystemConfigDataService).environment$,
    { requireSync: true }
  );

  readonly callers = signal<readonly DraftCaller[]>([]);
  readonly unclear = signal<readonly Unclear[]>([]);
  readonly openRows = signal<readonly OpenRows[]>([]);
  /** It was kept for a person by somebody else, or by an AI client. */
  readonly prepared = signal<Prepared | null>(null);
  /** Why such a draft cannot be made live. */
  readonly closed = signal<Closed | null>(null);
  /** Who gets the key. */
  readonly receiver = signal<Person>(NOBODY);
  /** Who decides about the columns that nobody has decided about. */
  readonly decider = signal<Person>(NOBODY);
  readonly whatFor = signal('');

  private looks = signal<ReadonlyMap<string, Look>>(new Map());
  /** With what the rules know of ids: held back they are another number. */
  private looked = computed<ReadonlyMap<string, Look>>(() => {
    const values = this.rules.book()?.facts.values;
    return new Map(
      [...this.looks()].map(([place, look]): [string, Look] => {
        const at = place.indexOf('.');
        const numbers = new Set(
          (values?.columns?.(place.slice(0, at), place.slice(at + 1)) ?? [])
            .filter(({ number }) => number)
            .map(({ column }) => column)
        );
        return look.state === 'ready' && numbers.size
          ? [
              place,
              {
                ...look,
                columns: look.columns.map(one =>
                  numbers.has(one.name) ? { ...one, number: true } : one
                ),
              },
            ]
          : [place, look];
      })
    );
  });
  /** One row of a table without its personal data. */
  private rows = signal<ReadonlyMap<string, Record<string, unknown> | null>>(
    new Map()
  );
  /** Names of columns where nothing says more about them. */
  private named = signal<ReadonlyMap<string, readonly string[]>>(new Map());
  /** What somebody who reads a table already gets of it today, by the ref of
   *  the caller and the table. */
  private saids = signal<ReadonlyMap<string, readonly SaidColumn[] | 'failed'>>(
    new Map()
  );
  /** What becomes of later columns for somebody whom the draft leaves as they
   *  are: no check is made of that. */
  private laters = signal<ReadonlyMap<number, SaidLater | null>>(new Map());
  /** Tables whose columns somebody opened. */
  private openedTables = signal<ReadonlySet<string>>(new Set());
  /** Columns that a scan has found on the way to going live. */
  readonly found = signal<readonly string[]>([]);
  /** That scan gives somebody something else than was on the page. */
  readonly scanned = signal(false);
  readonly check = signal<DraftCheck | null>(null);
  /** The last answer, which stands while the next one is on its way. */
  readonly answered = signal<DraftCheck | null>(null);
  /** The draft that `check` is about: a column that a scan has just found
   *  makes it another one. */
  private checkedBody = signal('');
  readonly checking = signal(false);
  readonly checkError = signal<AppError | null>(null);
  readonly busy = signal(false);
  readonly error = signal<AppError | null>(null);
  readonly loading = signal(false);
  private nextRef = 1;

  readonly parts = computed(() => this.environment().platform?.rules ?? {});
  /** Personal data can be covered here. */
  readonly covers = computed(() => !!this.rules.book()?.facts.values);
  readonly coverage = computed<Coverage>(() => {
    if (this.covers()) return 'covers';
    if (this.rules.missing().includes('values')) return 'lost';
    if (this.may.who() !== 'admin') return 'unseen';
    return this.rules.stand() ? 'none' : 'reading';
  });
  readonly callerFilters = computed(
    () => this.environment().platform?.callerFilters === true
  );
  readonly limits = computed(() => !!this.rules.book()?.facts.limits);

  /** The names a text is read with. */
  readonly names = computed<Names>(() => {
    return namesOf(this.rules);
  });

  /** Names that keys and roles have already. */
  private taken = computed(() => {
    const { callers, roles } = this.names();
    const lower = (list: ReadonlyArray<{ name: string }>) =>
      new Set(list.map(({ name }) => name.toLowerCase()));
    return { callers: lower(callers), roles: lower(roles) };
  });

  private known: Known = {
    tables: api => this.tables(api),
    columns: (api, table) => {
      const look = this.look(api, table);
      return look?.state === 'ready' ? look.columns : null;
    },
    said: (caller, api, table) => {
      if (!this.had(caller, api, table)) {
        return this.checkedColumns(caller, api, table);
      }
      const said = this.saids().get(saidAt(caller.ref, api, table));
      return said && said !== 'failed' ? said : null;
    },
  };

  /** What is sent. Null while something is missing. */
  readonly body = computed(() => {
    const callers = this.callers();
    if (!callers.length || !callers.every(isComplete)) return null;
    if (this.problem() || this.unclear().length) return null;
    if (this.rowsAsked() || this.askGroups() || this.withoutTools()) {
      return null;
    }
    if (callers.every(caller => this.unchanged(caller))) return null;
    const body = bodyOf(callers, this.known, (caller, api, table) =>
      this.had(caller, api, table)
    );
    // Changes says later who prepared it.
    const title = this.prepared()?.title;
    return title ? { ...body, name: `${title}${body.name}` } : body;
  });

  /** The first API that an AI agent would newly get and has no tools for: it
   *  is neither tables nor files. What it has already stays. */
  readonly withoutTools = computed<{ ref: number; api: string } | null>(() => {
    for (const caller of this.callers()) {
      const api = Object.keys(caller.access).find(name =>
        this.hasNoTools(caller, name)
      );
      if (api) return { ref: caller.ref, api };
    }
    return null;
  });

  /** Groups of the kinds of APIs, read when an agent is to get one that is no
   *  database. Null: not yet. */
  private groups = signal<ReadonlyMap<string, string> | null>(null);
  /** An agent gets something of which that is not known yet. */
  private askGroups = computed(
    () =>
      !this.groups() &&
      this.callers().some(
        ({ kind, access, before }) =>
          kind === 'agent' &&
          Object.keys(access).some(
            name =>
              access[name].whole?.length &&
              !before[name]?.whole?.length &&
              this.api(name)?.kind === 'whole'
          )
      )
  );

  hasNoTools({ kind, access, before }: DraftCaller, api: string): boolean {
    const type = this.api(api)?.type;
    const group = type && this.groups()?.get(type);
    return (
      kind === 'agent' &&
      !!access[api]?.whole?.length &&
      !before[api]?.whole?.length &&
      !!group &&
      !serviceKindOf(group, type)
    );
  }

  /** What was said about rows and is of no table yet, or not of all that are
   *  given with it. */
  readonly looseRows = computed(() =>
    this.openRows().filter(({ ref, api, table, used = [] }) => {
      const access = this.caller(ref)?.access;
      if (table !== null || !access) return false;
      const all = api ? access[api] : undefined;
      return (
        !!all?.every?.length ||
        !!all?.whole?.length ||
        !used.some(place => {
          const at = place.indexOf('.');
          return gets(access[place.slice(0, at)], place.slice(at + 1)).length;
        })
      );
    })
  );

  /** The first table of which it is open what rows are given: words that were
   *  not understood, or a condition without its column or value. */
  readonly rowsAsked = computed<{
    ref: number;
    api: string | null;
    table: string | null;
  } | null>(() => {
    for (const { ref, access, before } of this.callers()) {
      for (const [api, { tables }] of Object.entries(access)) {
        for (const [table, { verbs, filters }] of Object.entries(tables)) {
          if (!verbs.length) continue;
          const had = before[api]?.tables[table]?.filters;
          if (
            this.openRowsOf(ref, api, table) ||
            (filters !== had && !filters.every(isWhole))
          ) {
            return { ref, api, table };
          }
        }
      }
    }
    const [loose] = this.looseRows();
    return loose ?? null;
  });

  /** Where personal data comes as stored without a word why. */
  readonly noReason = computed(() => {
    for (const caller of this.callers()) {
      for (const api of apisIn(caller)) {
        const read = tablesOf(caller.access[api], this.tables(api), 'read');
        for (const table of read) {
          if (caller.real[placeOf(api, table)]?.trim()) continue;
          const had = this.had(caller, api, table);
          const now = this.known.said?.(caller, api, table);
          const gives = columnsFor(caller, api, table, this.known, had).some(
            ({ column, gets: as }) =>
              column.stands === 'personal' &&
              as === 'real' &&
              now?.find(one => one.column === column.name)?.now !== 'real'
          );
          if (gives) return { ref: caller.ref, api, table };
        }
      }
    }
    return null;
  });

  /** Why a name does not do. */
  readonly problem = computed<{ ref: number; free: string } | null>(() => {
    const seen = new Set(this.taken().callers);
    for (const { existing, moves, name, ref } of this.callers()) {
      if (existing || moves || !name.trim()) continue;
      if (nameTaken(name, seen)) return { ref, free: freeName(name, seen) };
      seen.add(name.trim().toLowerCase());
    }
    return null;
  });

  /** Tables with their columns still on their way: what the page says about
   *  them would not be true yet. */
  readonly looking = computed(() => {
    const tables = this.newTables();
    if (!tables.length) return false;
    const coverage = this.coverage();
    return (
      coverage === 'reading' ||
      (coverage === 'covers' &&
        tables.some(({ api, table }) => {
          const look = this.look(api, table);
          return !look || look.state === 'reading';
        }))
    );
  });

  readonly ready = computed(
    () =>
      !!this.body() &&
      !this.looking() &&
      this.coverage() !== 'lost' &&
      !this.noReason() &&
      (!this.parts().draft ||
        (!!this.check() &&
          !this.checking() &&
          this.checkedBody() === JSON.stringify(this.body())))
  );

  /** What keeps the draft from going live; null when nothing does. */
  readonly missing = computed<Missing | null>(() => {
    if (this.ready()) return null;
    const callers = this.callers();
    const nameless = callers.some(({ name }) => !name.trim());
    const bare = !callers.every(getsSomething);
    if (this.unclear().length) return 'unclear';
    if (nameless) return bare ? 'nameAndTable' : 'name';
    if (this.problem()) return 'taken';
    if (bare) return 'table';
    if (this.withoutTools()) return 'noTools';
    if (this.askGroups()) return 'wait';
    if (this.rowsAsked()) return 'rows';
    if (!this.body()) return 'change';
    if (this.coverage() === 'lost') return 'coverage';
    if (this.noReason()) return 'why';
    return this.checkError() ? 'check' : 'wait';
  });

  /** Tables that somebody is about to read for the first time. */
  readonly newFor = computed(() => {
    const found: Array<{ caller: DraftCaller; api: string; table: string }> =
      [];
    for (const caller of this.callers()) {
      for (const api of caller.touched) {
        if (caller.access[api]?.whole) continue;
        for (const table of tablesOf(
          caller.access[api],
          this.tables(api),
          'read'
        )) {
          if (!this.had(caller, api, table)) found.push({ caller, api, table });
        }
      }
    }
    return found;
  });
  /** The same, each once. */
  readonly newTables = computed(() => [
    ...new Map(
      this.newFor().map(({ api, table }) => [
        placeOf(api, table),
        { api, table },
      ])
    ).values(),
  ]);

  /** Tables the page shows a row of: the new ones, and those of somebody that
   *  are changed. */
  readonly shownTables = computed(() => {
    const found = new Map(
      this.newTables().map(one => [placeOf(one.api, one.table), one])
    );
    for (const caller of this.callers()) {
      for (const api of apisOf(caller)) {
        const read = tablesOf(caller.access[api], this.tables(api), 'read');
        const changed = this.changed(caller, api);
        for (const table of read) {
          const place = placeOf(api, table);
          if (changed.includes(table) || this.openedTables().has(place)) {
            found.set(place, { api, table });
          }
        }
      }
    }
    return [...found.values()];
  });

  /** Columns that are held back because nobody has decided about them, for
   *  whom they are and in general. */
  readonly undecided = computed(() =>
    this.newFor().flatMap(({ caller, api, table }) => {
      const look = this.look(api, table);
      return look?.state === 'ready'
        ? look.columns
            .filter(
              column =>
                column.stands === 'decide' &&
                !chosenWay(caller, api, table, column)
            )
            .map(column => ({ ref: caller.ref, api, table, column }))
        : [];
    })
  );

  /** Of these, what conditions on rows and links between tables need. */
  readonly needed = computed(() =>
    this.covers()
      ? neededBy(this.callers(), {
          tables: api => this.tables(api),
          looked: (api, table) => this.known.columns(api, table),
          arriving: (caller, api, table) => {
            const columns = this.columnsOf(caller, api, table);
            return columns === 'failed' ? null : columns;
          },
          isNew: (caller, api, table) => !this.had(caller, api, table),
        })
      : []
  );

  /** Tables that somebody reads today and that are otherwise in the draft. */
  private changedTables = computed(() =>
    this.callerColumns.there()
      ? this.callers().flatMap(caller =>
          caller.existing
            ? apisIn(caller).flatMap(api =>
                this.changed(caller, api).flatMap(table =>
                  table !== null &&
                  this.had(caller, api, table) &&
                  gets(caller.access[api], table).includes('read')
                    ? [{ ref: caller.ref, api, table }]
                    : []
                )
              )
            : []
        )
      : []
  );

  /** Somebody has put something into it. */
  readonly begun = computed(
    () =>
      this.unclear().length > 0 ||
      this.callers().some(
        caller =>
          !this.unchanged(caller) &&
          (caller.existing || !!caller.name.trim() || getsSomething(caller))
      )
  );

  constructor() {
    toObservable(this.askGroups)
      .pipe(
        filter(Boolean),
        switchMap(() =>
          this.http
            .get<{
              resource?: Array<{ name: string; group: string }>;
            }>(URLS.SERVICE_TYPE, {
              params: { fields: 'name,group' },
              context: silent(),
            })
            .pipe(
              map(({ resource = [] }) => resource),
              // Not known: the server has the last word.
              catchError(() => of([]))
            )
        ),
        takeUntilDestroyed()
      )
      .subscribe(all =>
        this.groups.set(new Map(all.map(({ name, group }) => [name, group])))
      );
    // The tables of every API that somebody gets something of.
    toObservable(
      computed(() => [...new Set(this.callers().flatMap(apisOf))].join())
    )
      .pipe(takeUntilDestroyed())
      .subscribe(names => {
        for (const name of names.split(',').filter(Boolean)) {
          const api = this.rules.book()?.api(name);
          if (api?.kind === 'tables') this.rules.readTables(api);
        }
      });
    toObservable(
      computed(() =>
        [...new Set(this.callers().flatMap(apisOf))]
          .filter(name => this.tables(name).length && !this.lists().has(name))
          .join()
      )
    )
      .pipe(takeUntilDestroyed())
      .subscribe(names => {
        for (const name of names.split(',').filter(Boolean)) {
          this.readProcedures(name)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe();
        }
      });
    toObservable(
      computed(() =>
        [
          // What covers may be known later than the tables.
          this.coverage(),
          ...this.shownTables().map(({ api, table }) => placeOf(api, table)),
        ].join('\n')
      )
    )
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.lookAtNew());
    // What a changed table gives of its columns is said before it goes live.
    toObservable(computed(() => JSON.stringify(this.changedTables())))
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        const tables = this.changedTables().slice(0, MOST_READ);
        for (const { ref, api, table } of tables) {
          this.readSaid(ref, api, table);
        }
      });
    toObservable(computed(() => JSON.stringify(this.body())))
      .pipe(
        distinctUntilChanged(),
        tap(() => {
          this.check.set(null);
          this.checkError.set(null);
          this.checking.set(!!this.body() && !!this.parts().draft);
        }),
        debounceTime(PAUSE_MS),
        switchMap(() => this.readCheck()),
        takeUntilDestroyed()
      )
      .subscribe();
  }

  private seen = new Map<string, readonly string[]>();
  /** Tables whose columns are being read for one caller. */
  private reading = new Set<string>();
  /** Tables whose row was asked for. */
  private asked = new Set<string>();

  api(name: string): Api | null {
    return this.rules.book()?.api(name) ?? null;
  }

  tables(api: string): readonly string[] {
    const known = this.api(api);
    const names = (known && this.rules.book()?.tables(known).names) || [];
    // While they are read again, what was known still stands.
    if (names.length) this.seen.set(api, names);
    return names.length ? names : (this.seen.get(api) ?? names);
  }

  private lists = signal<ReadonlyMap<string, readonly string[] | 'reading'>>(
    new Map()
  );

  /** Its stored procedures by name; none while nobody knows. */
  procedures(api: string): readonly string[] {
    const known = this.lists().get(api);
    return known && known !== 'reading' ? known : [];
  }

  /** Lists them. Where asking costs money that waits until the tables are
   *  listed, which a person does. The list names them and runs none. */
  readProcedures(name: string): Observable<readonly string[]> {
    const api = this.api(name);
    const known = this.lists().get(name);
    if (known && known !== 'reading') return of(known);
    if (
      api?.kind !== 'tables' ||
      (costsPerUse(api) && !this.tables(name).length)
    ) {
      return of([]);
    }
    const note = (names: readonly string[] | 'reading') =>
      this.lists.update(all => new Map(all).set(name, names));
    note('reading');
    return this.http
      .get<{
        resource?: Array<{ name: string } | string>;
      }>(`${BASE_URL}/${encodeURIComponent(name)}/_proc`, { context: silent() })
      .pipe(
        map(({ resource = [] }): readonly string[] =>
          resource.map(one => (typeof one === 'string' ? one : one.name))
        ),
        // A database without them says so with an error.
        catchError(() => of<readonly string[]>([])),
        tap(names => note(names))
      );
  }

  /** Whether one caller may call a procedure. */
  setCall(ref: number, api: string, name: string, may: boolean): void {
    this.changeApi(ref, api, access => withCall(access, api, name, may));
  }

  look(api: string, table: string): Look | null {
    return this.looked().get(placeOf(api, table)) ?? null;
  }

  row(api: string, table: string): Record<string, unknown> | null {
    return this.rows().get(placeOf(api, table)) ?? null;
  }

  columnNames(api: string, table: string): readonly string[] {
    const look = this.look(api, table);
    return look?.state === 'ready'
      ? look.columns.map(({ name }) => name)
      : (this.named().get(placeOf(api, table)) ?? []);
  }

  had(caller: DraftCaller, api: string, table: string): boolean {
    return gets(caller.before[api], table).includes('read');
  }

  knowing(): Known {
    return this.known;
  }

  /** One caller gets a column otherwise than the others: in a table that is
   *  new to it, or where this server keeps an answer for one caller. */
  canChoose(caller: DraftCaller, api: string, table: string): boolean {
    return (
      this.covers() &&
      gets(caller.access[api], table).includes('read') &&
      (!this.had(caller, api, table) ||
        (!!caller.existing && this.callerColumns.there()))
    );
  }

  /** Every column of a table for one caller; null while they are read. */
  columnsOf(
    caller: DraftCaller,
    api: string,
    table: string
  ): CallerColumn[] | 'failed' | null {
    const look = this.look(api, table);
    if (look?.state !== 'ready')
      return look?.state === 'failed' ? 'failed' : null;
    const had = this.had(caller, api, table);
    const said = this.saids().get(saidAt(caller.ref, api, table));
    if (had && (!said || said === 'failed')) return said ?? null;
    const row = this.row(api, table);
    return listOf(
      look.columns,
      had && said !== 'failed' ? (said ?? null) : null,
      column => chosenWay(caller, api, table, column),
      name => (row && name in row ? shortText(row[name]) : undefined),
      had ? undefined : this.checkedColumns(caller, api, table)
    );
  }

  /** What the last check said of a table that is new to somebody. */
  private checkedColumns(
    caller: DraftCaller,
    api: string,
    table: string
  ): SaidColumn[] | null {
    const all = this.answered()?.data?.columns?.filter(
      one =>
        one.role === roleRef(caller) &&
        one.service === api &&
        one.table === table
    );
    return all?.length ? all : null;
  }

  /** What becomes of personal columns that are added later. `waits`: that was
   *  said of the draft as it was before. */
  laterOf(caller: DraftCaller): { said: SaidLater | null; waits: boolean } {
    if (this.unchanged(caller)) {
      return { said: this.laters().get(caller.ref) ?? null, waits: false };
    }
    const said = this.answered()?.data?.later?.find(
      ({ role }) => role === roleRef(caller)
    );
    const body = this.body();
    return {
      said: said ?? null,
      waits: !body || this.checkedBody() !== JSON.stringify(body),
    };
  }

  /** Reads what a list of columns needs, also of a table that is not new. */
  openColumns(ref: number, api: string, table: string): void {
    this.openedTables.update(all => new Set([...all, placeOf(api, table)]));
    this.readSaid(ref, api, table);
  }

  /** How somebody who exists gets the columns of a table today. */
  private readSaid(ref: number, api: string, table: string): void {
    const caller = this.caller(ref);
    const at = saidAt(ref, api, table);
    const before = this.saids().get(at);
    if (!caller?.existing || (before && before !== 'failed')) return;
    if (!this.had(caller, api, table) || !this.callerColumns.there()) return;
    if (this.reading.has(at)) return;
    this.reading.add(at);
    this.callerColumns
      .look({
        role: caller.existing.role,
        service: api,
        table,
        callers: caller.existing.caller ? [caller.existing.caller] : [],
        ai: caller.kind === 'agent',
      })
      .pipe(
        tap(({ later }) =>
          this.laters.update(all => new Map(all).set(ref, later))
        ),
        map(({ columns }) => columns),
        catchError(() => of('failed' as const)),
        finalize(() => this.reading.delete(at)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(said => this.saids.update(all => new Map(all).set(at, said)));
  }

  caller(ref: number): DraftCaller | undefined {
    return this.callers().find(one => one.ref === ref);
  }

  // Leaving it and coming back

  saved(): DraftSaved {
    return {
      callers: this.callers(),
      unclear: this.unclear(),
      openRows: this.openRows(),
      prepared: this.prepared(),
      receiver: this.receiver(),
      decider: this.decider(),
      whatFor: this.whatFor(),
    };
  }

  /** Without an argument it is empty again. */
  restore(from?: DraftSaved): void {
    this.callers.set(from?.callers ?? []);
    this.unclear.set(from?.unclear ?? []);
    this.openRows.set(from?.openRows ?? []);
    this.prepared.set(from?.prepared ?? null);
    this.closed.set(null);
    this.receiver.set(from?.receiver ?? NOBODY);
    this.decider.set(from?.decider ?? NOBODY);
    this.whatFor.set(from?.whatFor ?? '');
    this.error.set(null);
    this.found.set([]);
    this.scanned.set(false);
    this.answered.set(null);
    this.notFound.set([]);
    this.saids.set(new Map());
    this.laters.set(new Map());
    this.nextRef = Math.max(
      this.nextRef,
      ...this.callers().map(({ ref }) => ref + 1)
    );
    // What was chosen of a table it had is shown beside what it gets today.
    for (const { ref, columns, only } of this.callers()) {
      for (const place of new Set([
        ...Object.keys(columns).map(id => id.split('.').slice(0, 2).join('.')),
        ...Object.keys(only),
      ])) {
        const at = place.indexOf('.');
        this.openColumns(ref, place.slice(0, at), place.slice(at + 1));
      }
    }
  }

  // Changes to the draft

  add(more: Partial<DraftCaller> = {}): DraftCaller {
    const caller = newCaller(this.nextRef++, more);
    this.callers.update(all => [...all, caller]);
    return caller;
  }

  change(ref: number, with_: (caller: DraftCaller) => DraftCaller): void {
    this.callers.update(all =>
      all.map(one => (one.ref === ref ? with_(one) : one))
    );
  }

  drop(ref: number): void {
    this.callers.update(all => all.filter(one => one.ref !== ref));
    this.unclear.update(all => all.filter(one => one.ref !== ref));
    this.openRows.update(all => all.filter(one => one.ref !== ref));
  }

  rename(ref: number, name: string): void {
    this.change(ref, one => ({ ...one, name, roleName: this.roleName(name) }));
  }

  setKind(ref: number, kind: CallerIs): void {
    this.change(ref, one => ({ ...one, kind }));
  }

  /** One of several limits does not count any more. */
  dropLimit(ref: number, limit: Limit): void {
    this.change(ref, one => ({
      ...one,
      also: one.also?.filter(other => other !== limit),
    }));
  }

  /** Limits of other periods beside the first one. */
  setMoreLimits(ref: number, also: readonly Limit[]): void {
    this.change(ref, one => ({ ...one, also }));
  }

  setLimit(ref: number, limit: Limit | null): void {
    this.change(ref, one => ({ ...one, limit }));
  }

  setVerbs(
    ref: number,
    api: string,
    table: string | null,
    verbs: Verb[]
  ): void {
    const had = gets(this.caller(ref)?.access[api], table).length > 0;
    this.changeApi(ref, api, access =>
      withVerbs(access, table, verbs, this.tables(api))
    );
    if (had || !verbs.length || table === null) return;
    this.rowsFor(ref, api, table);
  }

  private rowsFor(ref: number, api: string, table: string): void {
    // What was said of rows before there was a table is of this one too.
    for (const one of this.openRows()) {
      if (
        one.rows &&
        one.ref === ref &&
        one.table === null &&
        (!one.api || one.api === api)
      ) {
        this.applyRows(ref, api, table, one.rows);
        const used = [...(one.used ?? []), placeOf(api, table)];
        this.openRows.update(all =>
          all.map(other => (other === one ? { ...one, used } : other))
        );
      }
    }
  }

  /** Several tables in one step: read where it has nothing yet, or nothing of
   *  any of them. */
  setTables(
    ref: number,
    api: string,
    tables: readonly string[],
    read: boolean
  ): void {
    const access = this.caller(ref)?.access[api];
    const change = tables.filter(
      table => gets(access, table).length > 0 !== read
    );
    if (!change.length) return;
    this.changeApi(ref, api, now =>
      change.reduce(
        (all, table) =>
          withVerbs(all, table, read ? ['read'] : [], this.tables(api)),
        now
      )
    );
    if (read) for (const table of change) this.rowsFor(ref, api, table);
  }

  /** All tables, also those that come later. */
  setEvery(ref: number, api: string, verbs: Verb[] | null): void {
    this.changeApi(ref, api, access => ({
      ...access,
      every: verbs?.length ? verbs : null,
      tables: {},
    }));
  }

  /** What the words about the rows of a table were, while they are open. */
  openRowsOf(ref: number, api: string, table: string): OpenRows | null {
    return (
      this.openRows().find(
        one => one.ref === ref && one.api === api && one.table === table
      ) ?? null
    );
  }

  /** A condition to be filled in. */
  askRows(ref: number, api: string, table: string): void {
    const now = this.caller(ref)?.access[api]?.tables[table]?.filters ?? [];
    this.putFilters(ref, api, table, [
      ...now,
      { name: '', operator: '=', value: '' },
    ]);
  }

  /** The rows of a table are as they were before anything was said. */
  takeRowsOut(ref: number, api: string, table: string): void {
    const before = this.caller(ref)?.before[api]?.tables[table]?.filters;
    this.putFilters(ref, api, table, before ?? []);
    this.settleRows(ref, api, table);
  }

  /** The conditions that stand there are what was meant. */
  settleRows(ref: number, api: string, table: string): void {
    const open = this.openRowsOf(ref, api, table);
    this.openRows.update(all => all.filter(one => one !== open));
  }

  /** The new condition takes the place of the one on the same column. */
  takeInstead(ref: number, api: string, table: string): void {
    const open = this.openRowsOf(ref, api, table);
    if (open?.instead) this.setFilters(ref, api, table, [...open.instead]);
  }

  /** What was said of rows does not count any more. */
  dropRows(one: OpenRows): void {
    this.openRows.update(all => all.filter(other => other !== one));
  }

  setFilters(
    ref: number,
    api: string,
    table: string,
    filters: RowFilter[]
  ): void {
    this.putFilters(ref, api, table, filters);
    if (filters.every(isWhole)) this.settleRows(ref, api, table);
  }

  /** The conditions of a text for one table. What is not sure stays open. */
  private applyRows(
    ref: number,
    api: string,
    table: string,
    { text, conditions, open, known, places }: AskedRows
  ): void {
    const place = placeOf(api, table);
    const looked = known.includes(place);
    const here = conditions.map(one => ({
      ...one,
      own: one.at.find(at => at.api === api && at.table === table)?.name,
    }));
    // "Claims and members where region is 3": the one that has a region.
    const others = here.filter(
      ({ own, at }) =>
        !own &&
        at.some(there =>
          places.some(
            one => one.table === there.table && one.apis.includes(there.api)
          )
        )
    );
    if (looked && !open && here.length && others.length === here.length) return;
    const { filters: now = [], filterOp } =
      this.caller(ref)?.access[api]?.tables[table] ?? {};
    const more = here
      .filter(one => !looked || !others.includes(one))
      .map(
        ({ own, column, operator, value }): RowFilter => ({
          name: own ?? (looked ? '' : column),
          operator,
          value,
        })
      )
      .filter(
        one =>
          !now.some(
            had =>
              had.name === one.name &&
              had.operator === one.operator &&
              had.value === one.value
          )
      );
    // Beside another condition on the same column, both can be meant.
    const again = more.some(({ name }) => now.some(had => had.name === name));
    // Conditions of which one is enough take no other that has to hold.
    const either = now.length > 1 && /or/i.test(filterOp ?? '');
    if (more.length && !either) {
      this.putFilters(ref, api, table, [...now, ...more]);
    }
    if (open || again || (either && more.length) || !more.every(isWhole)) {
      this.openRows.update(all => {
        const had = all.find(
          one => one.ref === ref && one.api === api && one.table === table
        );
        const clear = again && !open && !either && !had && more.every(isWhole);
        const instead = [
          ...now.filter(({ name }) => !more.some(one => one.name === name)),
          ...more,
        ];
        return [
          ...all.filter(one => one !== had),
          {
            ref,
            api,
            table,
            text: had && had.text !== text ? `${had.text}, ${text}` : text,
            ...(clear && { instead }),
          },
        ];
      });
    }
  }

  private putFilters(
    ref: number,
    api: string,
    table: string,
    filters: RowFilter[]
  ): void {
    this.changeApi(ref, api, access => ({
      ...access,
      tables: {
        ...access.tables,
        [table]: {
          filterOp: 'AND',
          ...access.tables[table],
          verbs: [...gets(access, table)],
          filters,
        },
      },
    }));
  }

  /** How one caller gets some columns. It says nothing about anybody else, and
   *  nothing about what they are. */
  choose(
    ref: number,
    api: string,
    table: string,
    names: readonly string[],
    way: Way
  ): void {
    this.change(ref, one => ({
      ...one,
      columns: {
        ...one.columns,
        ...Object.fromEntries(
          names.map(name => [columnPlace(api, table, name), way])
        ),
      },
    }));
  }

  /** Nothing of a table but these columns. */
  setOnly(ref: number, api: string, table: string, names: string[]): void {
    this.change(ref, one => ({
      ...one,
      only: { ...one.only, [placeOf(api, table)]: names },
    }));
  }

  /** Why it needs personal data as it is stored. */
  setReal(ref: number, api: string, table: string, why: string): void {
    this.change(ref, one => {
      const real = { ...one.real };
      if (why) real[placeOf(api, table)] = why;
      else delete real[placeOf(api, table)];
      return { ...one, real };
    });
  }

  private changeApi(
    ref: number,
    api: string,
    with_: (
      access: DraftCaller['access'][string]
    ) => DraftCaller['access'][string]
  ): void {
    this.change(ref, one => ({
      ...one,
      access: {
        ...one.access,
        [api]: with_(one.access[api] ?? emptyAccess()),
      },
      touched: one.touched.includes(api) ? one.touched : [...one.touched, api],
    }));
  }

  /** Which API a table of several is meant in. */
  settle(one: Unclear, api: string): void {
    this.unclear.update(all => all.filter(other => other !== one));
    const caller = this.caller(one.ref);
    if (caller) {
      this.setVerbs(one.ref, api, one.table, [
        ...new Set([...gets(caller.access[api], one.table), ...one.verbs]),
      ]);
      for (const rows of one.rows ?? []) {
        this.applyRows(one.ref, api, one.table, rows);
      }
    }
  }

  /** What somebody asked for in words. The roles it speaks of are read
   *  first. */
  take(asks: readonly Ask[], near: string | null = null): Observable<unknown> {
    const steps = new Map<string, Ask[]>();
    for (const ask of asks) {
      const key = ask.who.id ?? `new:${ask.who.name.toLowerCase()}`;
      steps.set(key, [...(steps.get(key) ?? []), ask]);
    }
    this.loading.set(true);
    return forkJoin([...steps.values()].map(all => this.begin(all, near))).pipe(
      tap(() => this.loading.set(false)),
      catchError(error => {
        this.loading.set(false);
        this.error.set(normalizeError(error));
        return EMPTY;
      })
    );
  }

  private begin(asks: Ask[], near: string | null): Observable<unknown> {
    const [{ who }] = asks;
    const like = asks.find(ask => ask.like)?.like ?? null;
    const start$ =
      who.kind === 'new'
        ? like
          ? this.startLike(like, who.name, who.agent)
          : of(this.startNew(who.name, who.agent))
        : this.startWith(who.id as string);
    return start$.pipe(
      tap(caller => {
        // "reads patients and visits": where patients is, visits is meant too.
        const certain = new Set(
          near !== null
            ? [near]
            : asks.flatMap(({ places }) =>
                places.flatMap(({ apis }) => (apis.length === 1 ? apis : []))
              )
        );
        for (const ask of asks) {
          if (ask.limit) this.setLimit(caller.ref, ask.limit);
          if (ask.also) this.setMoreLimits(caller.ref, ask.also);
          for (const place of ask.places) {
            const { apis: all, table } = place;
            const rows = ask.rows.filter(({ places }) =>
              places.includes(place)
            );
            const meant = all.filter(api => certain.has(api));
            const apis = meant.length === 1 ? meant : all;
            const [name] = apis;
            if (apis.length > 1 && table !== null) {
              this.unclear.update(all => [
                ...all,
                { ref: caller.ref, table, apis, verbs: ask.verbs, rows },
              ]);
              continue;
            }
            const now = this.caller(caller.ref)?.access[name];
            const plus = (had: readonly Verb[]) => [
              ...new Set([...had, ...ask.verbs]),
            ];
            if (table === null && rows.length) {
              // Rows are of tables: which ones, a person says.
              this.loosen(caller.ref, name, rows);
              if (!now) this.setEvery(caller.ref, name, null);
            } else if (table === null && this.api(name)?.kind === 'tables') {
              this.setEvery(caller.ref, name, plus(now?.every ?? []));
            } else {
              this.setVerbs(caller.ref, name, table, plus(gets(now, table)));
            }
            if (table === null) continue;
            for (const one of rows) {
              this.applyRows(caller.ref, name, table, one);
            }
          }
          this.loosen(
            caller.ref,
            null,
            ask.rows.filter(({ places }) => !places.length)
          );
          this.takeColumns(caller.ref, ask, certain);
        }
        // Last, so that it holds whatever else the text gives.
        for (const ask of asks) this.takeBack(caller.ref, ask, certain);
      }),
      switchMap(caller =>
        forkJoin([
          of(null),
          ...asks.map(ask =>
            this.takeCalls(
              caller.ref,
              ask,
              // "Reads orders and may call close_month": where orders is.
              asks.flatMap(({ places }) => places.flatMap(({ apis }) => apis))
            )
          ),
        ])
      )
    );
  }

  /** "But not payments", "cannot delete". */
  private takeBack(
    ref: number,
    { not = [], places: given }: Ask,
    certain: ReadonlySet<string>
  ): void {
    for (const { verbs, places } of not) {
      const from = places.length ? places : given;
      for (const { table, apis } of from) {
        const meant = apis.filter(api => apis.length === 1 || certain.has(api));
        for (const api of meant.length ? meant : apis) {
          const access = this.caller(ref)?.access[api];
          const left = (had: readonly Verb[]) =>
            had.filter(verb => !verbs.includes(verb));
          if (table !== null) {
            if (gets(access, table).length) {
              this.setVerbs(ref, api, table, left(gets(access, table)));
            }
          } else if (access?.whole) {
            this.setVerbs(ref, api, null, left(access.whole));
          } else if (access) {
            const tables = this.tables(api).filter(
              one => gets(access, one).length
            );
            if (access.every) this.setEvery(ref, api, left(access.every));
            else {
              for (const one of tables) {
                this.setVerbs(ref, api, one, left(gets(access, one)));
              }
            }
          }
        }
      }
      // A table that can be in several APIs is not given in any of them.
      if (places.length) {
        this.unclear.update(all =>
          all.flatMap(one => {
            if (
              one.ref !== ref ||
              !places.some(({ table }) => table === one.table)
            ) {
              return [one];
            }
            const rest = one.verbs.filter(verb => !verbs.includes(verb));
            return rest.length ? [{ ...one, verbs: rest }] : [];
          })
        );
      }
    }
  }

  /** "May call close_month": looked for in the APIs that were named, else in
   *  all of them. */
  private takeCalls(
    ref: number,
    { calls = [], callsNot = [], callsAt = [] }: Ask,
    beside: readonly string[]
  ): Observable<unknown> {
    if (!calls.length && !callsNot.length) return of(null);
    const named = callsAt.length ? callsAt : beside;
    const apis = (this.rules.book()?.apis ?? []).filter(
      ({ name, kind, on }) =>
        on && kind === 'tables' && (!named.length || named.includes(name))
    );
    return forkJoin([
      of([]),
      ...apis.map(({ name }) =>
        this.readProcedures(name).pipe(
          map(all => all.map(procedure => ({ api: name, procedure })))
        )
      ),
    ]).pipe(
      tap(lists => {
        const called = (name: string) =>
          lists
            .flat()
            .filter(one => one.procedure.toLowerCase() === name.toLowerCase());
        for (const name of callsNot) {
          const at = called(name);
          for (const one of at)
            this.setCall(ref, one.api, one.procedure, false);
          if (!at.length) this.notFound.update(all => [...all, name]);
        }
        for (const name of calls) {
          const at = called(name);
          const [one] = at;
          // In several APIs: which one is meant, a person says in the table.
          if (at.length === 1) this.setCall(ref, one.api, one.procedure, true);
          else this.notFound.update(all => [...all, name]);
        }
      })
    );
  }

  /** What a draft changes about the procedures of an API. */
  callsIn(caller: DraftCaller, api: string) {
    return callsChanged(caller, api, this.procedures(api));
  }

  /** Said of rows, and of no table yet. */
  loosen(ref: number, api: string | null, all: readonly AskedRows[]): void {
    this.openRows.update(open => [
      ...open,
      ...all.map(rows => ({ ref, api, table: null, text: rows.text, rows })),
    ]);
  }

  /** "Gets member_id covered", "without birth_date", "only id and status". */
  private takeColumns(
    ref: number,
    { columns, places }: Ask,
    certain: ReadonlySet<string>
  ): void {
    const only = new Map<
      string,
      { api: string; table: string; names: string[] }
    >();
    for (const one of columns) {
      const at = this.placesOf(ref, one, places, certain);
      if (!at.length) {
        this.notFound.update(all => [...all, one.name]);
        continue;
      }
      for (const { api, table } of at) {
        const caller = this.caller(ref);
        const had = !!caller && this.had(caller, api, table);
        if (one.wish === 'only' || (one.wish === 'gets' && !had)) {
          const place = placeOf(api, table);
          const here = only.get(place) ?? { api, table, names: [] };
          here.names.push(one.name);
          only.set(place, here);
        } else {
          const way = one.wish === 'gets' ? 'stored' : one.wish;
          this.choose(ref, api, table, [one.name], way);
        }
        this.openColumns(ref, api, table);
      }
    }
    for (const { api, table, names } of only.values()) {
      // What else is said of a column of them stays: "only id and email covered".
      const said = columns
        .filter(({ wish }) => wish === 'covered' || wish === 'stored')
        .map(({ name }) => name);
      this.setOnly(ref, api, table, [...new Set([...names, ...said])]);
    }
  }

  /** Tables where a column of this name is meant: the ones that were named,
   *  else those that the caller reads. Somebody new gets the only one that has
   *  it. */
  private placesOf(
    ref: number,
    { places: all }: AskedColumn,
    named: Ask['places'],
    certain: ReadonlySet<string>
  ): AskedColumn['places'] {
    const caller = this.caller(ref);
    if (named.some(({ table }) => table !== null)) {
      return all.filter(({ api, table }) =>
        named.some(
          one =>
            one.table === table &&
            one.apis.includes(api) &&
            (one.apis.length === 1 || certain.has(api))
        )
      );
    }
    const read = all.filter(({ api, table }) =>
      gets(caller?.access[api], table).includes('read')
    );
    if (read.length || all.length !== 1) return read;
    const [{ api, table }] = all;
    this.setVerbs(ref, api, table, ['read']);
    return all;
  }

  /** Columns of a text that no table of the caller has. */
  readonly notFound = signal<readonly string[]>([]);

  startNew(name: string, agent = false): DraftCaller {
    return this.add({
      name,
      kind: agent ? 'agent' : 'key',
      roleName: this.roleName(name),
    });
  }

  /** A caller or a role that exists. */
  startWith(id: string): Observable<DraftCaller> {
    const found = this.roleOf(id);
    if (!found) {
      return throwError(() => new Error('draft.gone'));
    }
    const { role, caller } = found;
    return this.accessOf(role.id).pipe(
      map(access =>
        this.add({
          name: caller?.name ?? role.name,
          kind: caller?.kind === 'agent' ? 'agent' : 'key',
          existing: {
            role: role.id,
            caller: caller?.id ?? null,
            rights: role.rights,
          },
          access,
          before: access,
          limit: this.limitOf(role.id),
          hadLimit: this.limitOf(role.id),
        })
      )
    );
  }

  startLike(id: string, name: string, agent = false): Observable<DraftCaller> {
    const found = this.roleOf(id);
    if (!found) return throwError(() => new Error('draft.gone'));
    const { role, caller } = found;
    return this.accessOf(role.id).pipe(
      map(access =>
        this.add({
          name,
          kind: agent ? 'agent' : 'key',
          roleName: this.roleName(name),
          like: { caller: caller?.id ?? id, name: caller?.name ?? role.name },
          access,
          touched: Object.keys(access),
          limit: this.limitOf(role.id),
        })
      )
    );
  }

  /** The others of its role keep what they have: this one gets a role of its
   *  own, with what is in the draft. */
  apart(ref: number): void {
    this.change(ref, one => {
      const [kind, id] = (one.existing?.caller ?? '').split(':');
      if (kind !== 'key') return one;
      return {
        ...one,
        moves: Number(id),
        existing: null,
        roleName: this.roleName(one.name),
        touched: Object.keys(one.access),
      };
    });
  }

  /** Others with the role that a draft changes. */
  sharing(caller: DraftCaller): string[] {
    const { existing } = caller;
    if (!existing) return [];
    const role = this.rules
      .book()
      ?.facts.sheet.roles.find(({ id }) => id === existing.role);
    return (role?.callers ?? [])
      .filter(({ id }) => id !== existing.caller)
      .map(({ name }) => name);
  }

  roleOf(id: string) {
    const roles = this.rules.book()?.facts.sheet.roles ?? [];
    for (const role of roles) {
      if (id === `role:${role.id}`) return { role, caller: null };
      const caller = role.callers.find(one => one.id === id);
      if (caller) return { role, caller };
    }
    return null;
  }

  private limitOf(role: number): Limit | null {
    const limit = this.rules.book()?.facts.limits?.get(role);
    if (!limit) return null;
    // A draft sets one of them; the others stay as they are.
    const { rate, period } = limit;
    return { rate, period };
  }

  private roleName(name: string): string | null {
    const free = freeName(name, this.taken().roles);
    return free === name.trim() ? null : free;
  }

  /** A draft that was kept for a person, as it was prepared. */
  openKept(id: string): Observable<unknown> {
    return this.readKept(id).pipe(
      switchMap(kept => {
        const closed: Closed | null = kept ? closedOf(kept) : { why: 'ended' };
        if (closed || !kept) return of(closed);
        const roles = [...new Set(rolesIn(kept))];
        const now$: Observable<Array<[number, RoleNow | null]>> = roles.length
          ? forkJoin(
              roles.map(role =>
                this.roleNow(role).pipe(
                  map((now): [number, RoleNow | null] => [role, now])
                )
              )
            )
          : of([]);
        return now$.pipe(
          map(all => {
            const now = new Map(all);
            const callers = callersIn(
              kept,
              role => now.get(role) ?? null,
              name => this.api(name)?.kind ?? null,
              name => this.tables(name)
            );
            if (!Array.isArray(callers)) return callers;
            this.prepared.set(preparedOf(kept));
            for (const caller of callers) {
              const { ref, columns } = this.add(caller);
              for (const place of new Set(
                Object.keys(columns).map(one =>
                  one.split('.').slice(0, 2).join('.')
                )
              )) {
                const at = place.indexOf('.');
                this.openColumns(ref, place.slice(0, at), place.slice(at + 1));
              }
            }
            return null;
          })
        );
      }),
      tap(closed => this.closed.set(closed))
    );
  }

  /** Whether it can still be made live; one whose day is over can, too, while
   *  it stands here. */
  stillOpen(id: string): Observable<unknown> {
    return this.readKept(id).pipe(
      catchError(() => of(null)),
      tap(now => this.closed.set(now && closedOf(now)))
    );
  }

  /** Null: there is none, or not any more, or this server keeps none. */
  private readKept(id: string): Observable<KeptAnswer | null> {
    return this.http
      .get<KeptAnswer>(`${DRAFT_URL}/${encodeURIComponent(id)}`, {
        context: silent(),
      })
      .pipe(
        catchError((error: unknown) =>
          normalizeError(error).status === 404
            ? of(null)
            : throwError(() => error)
        )
      );
  }

  private roleNow(id: number): Observable<RoleNow | null> {
    const role = this.roleOf(`role:${id}`)?.role;
    if (!role) return of(null);
    return this.linesOf(id).pipe(
      map(lines => ({
        rights: role.rights,
        name: role.name,
        callers: role.callers,
        lines,
        access: this.accessBy(lines),
        limit: this.limitOf(id),
      }))
    );
  }

  private accessOf(role: number): Observable<DraftCaller['access']> {
    return this.linesOf(role).pipe(map(lines => this.accessBy(lines)));
  }

  private linesOf(role: number): Observable<RoleLine[]> {
    return this.http
      .get<{
        roleServiceAccessByRoleId?: Array<{
          serviceId: number | null;
          component: string | null;
          verbMask: number;
          requestorMask: number;
          filters: RowFilter[] | null;
          filterOp: string | null;
        }>;
      }>(`${URLS.ROLES}/${role}`, {
        params: { related: 'role_service_access_by_role_id' },
        context: silent(),
      })
      .pipe(
        map(({ roleServiceAccessByRoleId: lines = [] }) => {
          const book = this.rules.book();
          return lines.map(
            (line): RoleLine => ({
              service:
                line.serviceId === null
                  ? null
                  : (book?.api(line.serviceId)?.name ?? `#${line.serviceId}`),
              component: line.component,
              verbMask: line.verbMask,
              requestorMask: line.requestorMask,
              filters: line.filters ?? [],
              filterOp: line.filterOp ?? 'AND',
            })
          );
        })
      );
  }

  private accessBy(read: readonly RoleLine[]): DraftCaller['access'] {
    return Object.fromEntries(
      (this.rules.book()?.apis ?? []).flatMap(api => {
        if (!read.some(({ service }) => !service || service === api.name))
          return [];
        const names = read
          .filter(({ service }) => service === api.name)
          .flatMap(
            ({ component }) =>
              /^_table\/([^/*]+)/.exec(component ?? '')?.[1] ?? []
          );
        // Its tables may not be read yet; the lines name some of them.
        return [
          [
            api.name,
            accessFrom(read, api.name, api.kind, [
              ...new Set([...this.tables(api.name), ...names]),
            ]),
          ],
        ];
      })
    );
  }

  // What the page shows about the tables

  /** Reads the columns of the tables that are new in the draft, and of one row
   *  what is not personal. Neither happens by itself where reading costs
   *  money. */
  private lookAtNew(): void {
    const byApi = new Map<string, string[]>();
    for (const { api, table } of this.shownTables()) {
      byApi.set(api, [...(byApi.get(api) ?? []), table]);
    }
    const coverage = this.coverage();
    for (const [name, tables] of byApi) {
      const api = this.api(name);
      if (!api) continue;
      const costs = costsPerUse(api);
      const unseen = tables.filter(table => !this.look(name, table));
      if (coverage === 'covers') {
        if (unseen.length) this.readColumns(name, unseen, costs);
      } else if (!costs && (coverage === 'none' || coverage === 'unseen')) {
        this.once(name, tables).forEach(table => this.readNames(name, table));
      }
    }
  }

  /** Those that were not asked for before. */
  private once(api: string, tables: string[]): string[] {
    const fresh = tables.filter(table => !this.asked.has(placeOf(api, table)));
    fresh.forEach(table => this.asked.add(placeOf(api, table)));
    return fresh;
  }

  /** What was known of the columns is older than the last scan. */
  private lookAgain(): void {
    this.looks.set(new Map());
    this.lookAtNew();
  }

  /** Looks at tables whose rows cost money, because somebody said so. */
  lookAnyway(api: string, tables: string[]): void {
    this.paid
      .ask([api])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(may => may && this.readColumns(api, tables, false));
  }

  private readColumns(api: string, tables: string[], costs: boolean): void {
    this.note(api, tables, () => ({ state: 'reading' }));
    const found$: Observable<LookedAt> = costs
      ? this.masking.columns(api, silent()).pipe(
          map(columns => ({
            columns: columns.filter(({ table }) => tables.includes(table)),
            failed: [],
          }))
        )
      : this.personal.look(api, tables);
    found$
      .pipe(
        catchError(() => of({ columns: [], failed: tables } as LookedAt)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(({ columns, failed }) => {
        this.note(api, tables, table => {
          if (failed.includes(table)) return { state: 'failed' };
          const own = columns.filter(one => one.table === table);
          if (costs && !own.length) return { state: 'cost' };
          return {
            state: 'ready',
            columns: own.map(one => tableColumn(one, api, table)),
          };
        });
        if (!costs) {
          this.once(api, tables).forEach(table => this.readRow(api, table));
        }
      });
  }

  private note(
    api: string,
    tables: string[],
    look: (table: string) => Look
  ): void {
    this.looks.update(all => {
      const next = new Map(all);
      for (const table of tables) next.set(placeOf(api, table), look(table));
      return next;
    });
  }

  private readRow(api: string, table: string): void {
    const look = this.look(api, table);
    const plain =
      look?.state === 'ready'
        ? look.columns.filter(({ stands }) => stands === 'plain')
        : [];
    if (!plain.length) return;
    this.http
      .get<{ resource?: Array<Record<string, unknown>> }>(
        `${BASE_URL}/${api}/_table/${encodeURIComponent(table)}`,
        {
          params: { limit: 1, fields: plain.map(({ name }) => name).join() },
          context: silent().set(VERBATIM_KEYS, true),
        }
      )
      .pipe(
        map(({ resource }) => resource?.[0] ?? null),
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(row =>
        this.rows.update(all => new Map(all).set(placeOf(api, table), row))
      );
  }

  /** Where nobody knows what is personal, no row is read. */
  private readNames(api: string, table: string): void {
    this.http
      .get<{ field?: Array<{ name: string }> }>(
        `${BASE_URL}/${api}/_schema/${encodeURIComponent(table)}`,
        { context: silent() }
      )
      .pipe(
        map(({ field = [] }) => field.map(({ name }) => name)),
        catchError(() => of([])),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(names =>
        this.named.update(all => new Map(all).set(placeOf(api, table), names))
      );
  }

  private readCheck(): Observable<unknown> {
    const body = this.body();
    if (!body || !this.parts().draft) return of(null);
    return this.saving.check(body).pipe(
      tap(answer => {
        this.check.set(answer);
        this.answered.set(answer);
        this.checkedBody.set(JSON.stringify(body));
        this.checking.set(false);
      }),
      catchError(error => {
        this.checkError.set(normalizeError(error));
        this.checking.set(false);
        return of(null);
      })
    );
  }

  checkAgain(): void {
    this.checking.set(true);
    this.checkError.set(null);
    this.readCheck().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
  }

  /** Tables that lose something, or get something else than before. */
  changed(caller: DraftCaller, api: string): Array<string | null> {
    const all = this.tables(api);
    const changed = changedIn(caller, api, all);
    if (changed.includes(null)) return changed;
    return all.filter(
      table =>
        changed.includes(table) ||
        (choosesIn(caller, placeOf(api, table)) &&
          gets(caller.access[api], table).includes('read'))
    );
  }

  /** It exists, and the draft leaves it as it is. */
  unchanged(caller: DraftCaller): boolean {
    return (
      !!caller.existing &&
      !caller.moves &&
      !caller.also?.length &&
      !Object.keys(caller.columns).length &&
      !Object.keys(caller.only).length &&
      JSON.stringify(caller.limit ?? null) ===
        JSON.stringify(caller.hadLimit ?? null) &&
      caller.touched.every(
        api =>
          JSON.stringify(caller.access[api]) ===
          JSON.stringify(caller.before[api])
      )
    );
  }

  // Saving

  /** `notes`: what is said of it, for whoever reads it later. */
  save(notes: readonly SheetNote[] = []): Observable<Saved> {
    const body = this.body();
    if (!body) return EMPTY;
    const checked = this.parts().draft ? this.check() : null;
    if (this.parts().draft && !checked) return EMPTY;
    const callers = this.callers();
    this.busy.set(true);
    this.error.set(null);
    this.scanned.set(false);
    return forkJoin([
      this.contact(this.receiver()),
      this.undecided().length ? this.contact(this.decider()) : of(null),
      this.serverNames(callers),
    ]).pipe(
      switchMap(([owner, decider, serverNames]) => {
        const keys = body.keys.map(key =>
          owner && !key.id ? { ...key, contactId: owner } : key
        );
        const [first] = this.undecided();
        const asked = [
          ...new Set(
            this.undecided()
              .filter(({ api }) => api === first?.api)
              .map(({ table, column }) => placeOf(table, column.name))
          ),
        ];
        return this.saving.save({
          body: { ...body, keys },
          callers,
          checked,
          kept: this.prepared()?.id,
          ...(this.parts().draftNotes && { notes }),
          serverNames,
          ask:
            decider && first
              ? {
                  contactId: decider,
                  service: first.api,
                  columns: asked,
                  whatFor: this.whatFor(),
                  name: !this.decides(first.api, this.decider().name),
                  send: this.parts().mail === 'ready',
                }
              : null,
        });
      }),
      catchError(error => {
        const problem = normalizeError(error);
        this.busy.set(false);
        const scanned = problem.message === SCAN_CHANGED;
        this.found.set(
          scanned && error instanceof ScanChanged ? error.columns : []
        );
        this.error.set(scanned ? null : problem);
        this.scanned.set(scanned);
        // Somebody changed something meanwhile: the next press goes by what
        // is there now.
        if (scanned) this.lookAgain();
        if (scanned || problem.status === 409) this.checkAgain();
        // Somebody else was faster, or it was replaced while it stood here.
        const kept = problem.status === 409 && this.prepared()?.id;
        if (kept) return this.stillOpen(kept).pipe(switchMap(() => EMPTY));
        return EMPTY;
      })
    );
  }

  /** Whether somebody is already named to decide about an API. */
  decides(api: string, name: string): boolean {
    const known = this.api(api);
    return !!(
      known &&
      this.rules
        .book()
        ?.about(known)
        ?.deciders.some(
          one => one.name.toLowerCase() === name.trim().toLowerCase()
        )
    );
  }

  /** The person as the server knows them; made when they are new. */
  private contact({ name, email }: Person): Observable<number | null> {
    const wanted = name.trim();
    const mail = email.trim();
    if ((!wanted && !mail) || !this.people.available()) return of(null);
    return this.people.all().pipe(
      switchMap(all => {
        const known = all.find(one =>
          mail
            ? one.email?.toLowerCase() === mail.toLowerCase()
            : one.name.toLowerCase() === wanted.toLowerCase()
        );
        return known
          ? of(known.id)
          : this.people
              .add({
                name: wanted || mail.split('@')[0],
                ...(mail && { email: mail }),
              })
              .pipe(map(({ id }) => id));
      })
    );
  }

  /** Free names for the servers that new agents connect to. */
  private serverNames(
    callers: readonly DraftCaller[]
  ): Observable<Record<number, string>> {
    const agents = callers.filter(
      ({ kind, existing, moves }) => kind === 'agent' && !existing && !moves
    );
    if (!agents.length) return of({});
    return this.http
      .get<{ resource?: Array<{ name: string }> }>(URLS.SYSTEM_SERVICE, {
        params: { fields: 'name', limit: 0 },
        context: silent(),
      })
      .pipe(
        catchError(() => of({ resource: [] })),
        map(({ resource = [] }) => {
          const taken = new Set(resource.map(({ name }) => name.toLowerCase()));
          return Object.fromEntries(
            agents.map(({ ref, name }) => {
              const stem = toServiceName(name) || 'agent';
              let free = stem;
              for (let n = 2; taken.has(free); n++) free = `${stem}_${n}`;
              taken.add(free);
              return [ref, free];
            })
          );
        })
      );
  }
}

const saidAt = (ref: number, api: string, table: string): string =>
  `${ref} ${placeOf(api, table)}`;

/** Enough of a value to know it again. */
export const shortText = (value: unknown): string => {
  const text =
    value === null || value === undefined
      ? 'null'
      : typeof value === 'object'
        ? JSON.stringify(value)
        : `${value}`;
  return text.length > MOST_LETTERS ? `${text.slice(0, MOST_LETTERS)}…` : text;
};
