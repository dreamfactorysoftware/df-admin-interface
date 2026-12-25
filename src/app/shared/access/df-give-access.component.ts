import { NgFor, NgIf, NgTemplateOutlet } from '@angular/common';
import {
  HttpClient,
  HttpErrorResponse,
  HttpParams,
} from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injectable,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  switchMap,
  tap,
  throwError,
  timeout,
  finalize,
} from 'rxjs';
import { DfAlertComponent } from '../components/df-alert/df-alert.component';
import { DfDisclosureComponent } from '../components/df-disclosure/df-disclosure.component';
import { DfErrorDetailComponent } from '../components/df-error-detail/df-error-detail.component';
import { DfSkeletonComponent } from '../components/df-skeleton/df-skeleton.component';
import { BASE_URL, URLS } from '../constants/urls';
import { DfPaywallService } from '../services/df-paywall.service';
import { AppError, headlineOf, normalizeError } from '../utilities/app-error';
import { dialogOpener } from '../utilities/dialog-opener';
import { generateApiKey } from '../utilities/hash';
import { silent } from '../utilities/http-contexts';
import { GiveAccessData, GiveAccessResult } from './access.types';
import {
  DfAccessReadyComponent,
  MadeAccess,
  McpServer,
  Period,
} from './df-access-ready.component';
import { DfCallersService } from './df-callers.service';
import {
  AccessChoice,
  AccessLevel,
  PARTS,
  PART_LEVELS,
  partLevelKey,
  Part,
  exampleCall,
  freeName,
  grantRows,
  nameTaken,
} from './give-access.logic';
import {
  ScannedColumn,
  looksPersonal,
  maskedByScan,
  personalByScan,
} from './personal-data';

interface TableChoice {
  name: string;
  /** Columns that look personal, or the table itself by its name. */
  personal: string[];
  /** Those that masking covers when it is on. */
  masked: ReadonlySet<string>;
}

type NameList = { resource?: Array<{ name: string }> };

/** A filter helps once the list no longer fits at a glance. */
const FILTER_FROM = 9;
/** More rows than this are found by typing, not by scrolling. */
const MOST_ROWS = 200;
/** Tables asked for their columns when no scan has seen them. */
const MOST_COLUMNS_READ = 60;
/** Nobody waits longer than this in front of a form that cannot be used. */
const NAMES_MS = 5_000;
const ANSWER_MS = 20_000;
const TABLE_GROUPS = ['Database', 'Big Data'];

/**
 * "Give access": one form that makes the role, its access rows, the key and
 * the rate limit, and then hands the key over.
 */
@Component({
  selector: 'df-give-access',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './df-give-access.component.html',
  styleUrls: ['./df-give-access.component.scss'],
  imports: [
    NgFor,
    NgIf,
    NgTemplateOutlet,
    ReactiveFormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    TranslocoPipe,
    DfAccessReadyComponent,
    DfAlertComponent,
    DfDisclosureComponent,
    DfErrorDetailComponent,
    DfSkeletonComponent,
  ],
})
export class DfGiveAccessComponent implements OnInit {
  readonly data = inject<GiveAccessData>(MAT_DIALOG_DATA);
  private ref =
    inject<MatDialogRef<DfGiveAccessComponent, GiveAccessResult>>(MatDialogRef);
  private http = inject(HttpClient);
  private transloco = inject(TranslocoService);
  private paywall = inject(DfPaywallService);
  private callers = inject(DfCallersService);
  private destroyRef = inject(DestroyRef);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  @ViewChild('title') private title?: ElementRef<HTMLElement>;

  readonly parts = PARTS;
  readonly partLevels = PART_LEVELS;
  readonly levelKey = partLevelKey;
  readonly periods: Array<Period | 'none'> = ['minute', 'hour', 'day', 'none'];

  readonly limitText = computed(() => ({
    key: `giveAccess.limit.${this.period()}`,
    params: { rate: this.rate.value },
  }));
  /** "claims", "5 tables", "every table": the end of the second title. */
  readonly what = computed(() => {
    const made = this.made();
    if (!made) return '';
    const { tables, everyTable, hasTables } = made;
    if (!hasTables || (!everyTable && !tables.length)) {
      return made.serviceLabel || made.serviceName;
    }
    return everyTable
      ? this.transloco.translate('giveAccess.what.every')
      : this.named(made.readOnly.length ? made.readOnly : tables);
  });
  readonly changes = computed(() => {
    const { tables = [], readOnly = [] } = this.made() ?? {};
    return this.named(tables.filter(table => !readOnly.includes(table)));
  });

  private named(tables: string[]): string {
    const [first, second] = tables;
    return tables.length === 1
      ? first
      : this.transloco.translate(
          `giveAccess.what.${tables.length === 2 ? 'two' : 'tables'}`,
          { first, second, count: tables.length }
        );
  }

  /** The level is that of the tables, so without any it says nothing. */
  readonly can = computed(() => {
    const made = this.made();
    if (made?.hasTables && !made.everyTable && !made.tables.length) {
      return 'giveAccess.can.parts';
    }
    if (made?.readOnly.length) {
      return `giveAccess.can.${made.level === 'delete' ? 'someDelete' : 'some'}`;
    }
    // "Only" is a promise that other parts of the API would break.
    const more = made && PARTS.some(part => made.parts[part] !== 'none');
    return `giveAccess.can.${
      made?.level === 'read' && more ? 'readMore' : made?.level
    }`;
  });

  private taken = new Set<string>();
  readonly name = new FormControl('', {
    nonNullable: true,
    validators: [
      Validators.pattern(/\S/),
      Validators.required,
      Validators.maxLength(64),
      ({ value }) => (nameTaken(value, this.taken) ? { taken: true } : null),
    ],
  });
  readonly rate = new FormControl(60, {
    nonNullable: true,
    validators: [
      Validators.required,
      Validators.min(1),
      Validators.pattern(/^\d+$/),
    ],
  });
  /** An empty name is a problem only once it is sent. */
  readonly nameErrors: ErrorStateMatcher = {
    isErrorState: control =>
      !!control?.invalid && (this.submitted || control.hasError('taken')),
  };
  readonly filter = new FormControl('', { nonNullable: true });

  readonly who = signal<'app' | 'agent'>(this.data.who ?? 'app');
  readonly change = signal(false);
  readonly mayDelete = signal(false);
  /** Null until the kind of API is known. */
  readonly hasTables = signal<boolean | null>(null);
  readonly tables = signal<TableChoice[] | null>(null);
  readonly tablesFailed = signal(false);
  /** The columns could not be looked at, so nothing is said about them. */
  readonly columnsUnknown = signal(false);
  readonly chosen = signal<ReadonlySet<string>>(new Set());
  /** Tables whose records may change too, once they are chosen. */
  readonly changing = signal<ReadonlySet<string>>(new Set());
  /** Masking is on, so personal values reach nobody new. */
  readonly masked = signal(false);
  readonly alsoNew = signal(false);
  readonly partLevel = signal<Record<Part, AccessLevel>>({
    schema: 'none',
    proc: 'none',
    func: 'none',
  });
  readonly query = signal('');
  readonly period = signal<Period | 'none'>('minute');
  readonly editLimit = signal(false);
  /** Rate limits exist on this license. */
  readonly limits = signal(false);
  readonly servers = signal<McpServer[]>([]);
  readonly server = signal<number | null>(null);

  readonly saving = signal(false);
  /** Role and key are on their way; before that, Cancel still works. */
  readonly sending = signal(false);
  readonly nothingChosen = signal(false);
  readonly error = signal<AppError | null>(null);
  /** The server gave no answer, so the key may exist. */
  readonly unsure = signal(false);
  readonly made = signal<MadeAccess | null>(null);

  /** Read or change is chosen for each table; without tables, for all. */
  readonly perTable = computed(
    () => !!this.hasTables() && !!this.tables()?.length
  );
  readonly mayChange = computed(() =>
    this.perTable()
      ? [...this.chosen()].some(name => this.changing().has(name))
      : this.change()
  );
  readonly level = computed<AccessLevel>(() =>
    !this.mayChange() ? 'read' : this.mayDelete() ? 'delete' : 'change'
  );
  readonly chosenMatching = computed(() =>
    this.matching().filter(({ name }) => this.chosen().has(name))
  );
  readonly allChanging = computed(
    () =>
      this.chosenMatching().length > 0 &&
      this.chosenMatching().every(({ name }) => this.changing().has(name))
  );
  readonly someChanging = computed(
    () =>
      !this.allChanging() &&
      this.chosenMatching().some(({ name }) => this.changing().has(name))
  );
  readonly matching = computed(() => {
    const query = this.query().trim().toLowerCase();
    return (this.tables() ?? []).filter(table =>
      table.name.toLowerCase().includes(query)
    );
  });
  /** The personal ones may be out of sight in the list. */
  readonly personalCount = computed(
    () => (this.tables() ?? []).filter(t => t.personal.length).length
  );
  readonly shown = computed(() => this.matching().slice(0, MOST_ROWS));
  readonly hiddenCount = computed(
    () => this.matching().length - this.shown().length
  );
  readonly filterable = computed(
    () => (this.tables()?.length ?? 0) >= FILTER_FROM
  );
  readonly allMatching = computed(
    () =>
      this.matching().length > 0 &&
      this.matching().every(({ name }) => this.chosen().has(name))
  );
  readonly someMatching = computed(
    () =>
      !this.allMatching() &&
      this.matching().some(({ name }) => this.chosen().has(name))
  );
  /** Tables that do not exist yet can only come along with all the others. */
  readonly offerNew = computed(
    () =>
      this.tables() !== null &&
      this.chosen().size === (this.tables()?.length ?? 0)
  );
  readonly everyTable = computed(() => this.offerNew() && this.alsoNew());

  /** Kept for every try, so that a second one finds what the first one made. */
  private apiKey = generateApiKey();
  private touched = false;
  private submitted = false;

  ngOnInit(): void {
    this.quiet(this.readNames()).subscribe();
    this.paywall
      .activatePaywall(['limit'])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(locked => this.limits.set(!locked));
    this.quiet(
      this.get<{ mode?: string }>(`${URLS.SYSTEM}/data_masking`)
    ).subscribe(res => this.masked.set(res?.mode === 'on'));
    this.loadShape();
    this.filter.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(query => this.query.set(query));
    if (this.who() === 'agent') this.loadServers();
    this.ref
      .keydownEvents()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(event => {
        // An open list closes first; it has marked the key as used.
        if (event.key === 'Escape' && !event.defaultPrevented) this.close();
      });
    this.ref
      .backdropClick()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.made() || !(this.touched || this.name.dirty)) this.close();
      });
  }

  close(): void {
    if (this.sending()) return;
    const made = this.made();
    this.ref.close(
      made
        ? {
            keyId: made.keyId,
            apiKey: made.apiKey,
            keyName: made.keyName,
            roleId: made.roleId,
          }
        : undefined
    );
  }

  /* ------------------------------ the form ------------------------------ */

  setWho(who: 'app' | 'agent'): void {
    this.touched = true;
    this.who.set(who);
    if (who === 'agent' && !this.servers().length) this.loadServers();
  }

  setChange(change: boolean): void {
    this.touched = true;
    this.change.set(change);
  }

  setChanging(names: string[], on: boolean): void {
    this.touched = true;
    this.changing.update(changing => {
      const next = new Set(changing);
      names.forEach(name => (on ? next.add(name) : next.delete(name)));
      return next;
    });
  }

  changeMatching(on: boolean): void {
    this.setChanging(
      this.chosenMatching().map(({ name }) => name),
      on
    );
  }

  toggle(table: string, on: boolean): void {
    this.pick([table], on);
  }

  toggleMatching(on: boolean): void {
    this.pick(
      this.matching().map(({ name }) => name),
      on
    );
  }

  private pick(names: string[], on: boolean): void {
    this.touched = true;
    this.nothingChosen.set(false);
    this.chosen.update(chosen => {
      const next = new Set(chosen);
      names.forEach(name => (on ? next.add(name) : next.delete(name)));
      return next;
    });
  }

  setPart(part: Part, level: AccessLevel): void {
    this.touched = true;
    this.nothingChosen.set(false);
    this.partLevel.update(levels => ({ ...levels, [part]: level }));
  }

  openLimit(): void {
    this.touched = true;
    this.editLimit.set(true);
    // The button that had the focus is gone.
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(
          '.limit-fields input, .limit-fields mat-select'
        )
        ?.focus()
    );
  }

  useFreeName(): void {
    this.name.setValue(this.suggestion);
    this.host.nativeElement
      .querySelector<HTMLElement>('[data-testid="give-access-name"]')
      ?.focus();
  }

  get suggestion(): string {
    return freeName(this.name.value, this.taken);
  }

  trackByName = (_: number, table: TableChoice) => table.name;

  /** The personal columns whose values the new key would really get. */
  readonly bare = computed(() => {
    const on = this.masked();
    return new Map(
      (this.tables() ?? []).map(({ name, personal, masked }) => [
        name,
        on ? personal.filter(column => !masked.has(column)) : personal,
      ])
    );
  });

  /* ------------------------------- reading ------------------------------ */

  private quiet<T>(read: Observable<T>): Observable<T | null> {
    return read.pipe(
      catchError(() => of(null)),
      takeUntilDestroyed(this.destroyRef)
    );
  }

  private get<T>(url: string, params: Record<string, string | number> = {}) {
    return this.http.get<T>(url, {
      params: new HttpParams({ fromObject: params }),
      context: silent(),
    });
  }

  private readNames(): Observable<unknown> {
    return forkJoin(
      [URLS.ROLES, URLS.APP].map(url =>
        this.get<NameList>(url, { fields: 'name', limit: 0 })
      )
    ).pipe(
      tap(lists => {
        this.taken = new Set(
          lists.flatMap(
            list => list?.resource?.map(({ name }) => name.toLowerCase()) ?? []
          )
        );
        this.name.updateValueAndValidity();
      })
    );
  }

  private loadShape(): void {
    if (!this.data.serviceType) {
      this.hasTables.set(true);
      this.loadTables();
      return;
    }
    this.quiet(
      this.get<{ group?: string }>(
        `${URLS.SERVICE_TYPE}/${encodeURIComponent(this.data.serviceType)}`,
        { fields: 'name,group' }
      )
    ).subscribe(type => {
      // Without an answer the list of tables decides.
      const hasTables = !type?.group || TABLE_GROUPS.includes(type.group);
      this.hasTables.set(hasTables);
      if (hasTables) this.loadTables();
    });
  }

  loadTables(): void {
    this.tables.set(null);
    this.tablesFailed.set(false);
    const service = encodeURIComponent(this.data.serviceName);
    this.get<{ resource?: string[] }>(`${BASE_URL}/${service}/_table`, {
      as_list: 'true',
    })
      .pipe(
        switchMap(res => this.withPersonal(res?.resource ?? [])),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: tables => {
          this.tables.set(tables);
          // Access is what somebody ticks, not what they forget to untick.
          this.chosen.set(
            new Set(
              tables
                .map(({ name }) => name)
                .filter(name => name === this.data.table)
            )
          );
        },
        error: () => {
          this.tables.set([]);
          this.tablesFailed.set(true);
        },
      });
  }

  /** What a masking scan says about the columns, or else their names. */
  private withPersonal(names: string[]): Observable<TableChoice[]> {
    if (!names.length) return of([]);
    return this.get<{ resource?: ScannedColumn[] }>(
      `${URLS.SYSTEM}/data_masking/column`,
      { service: this.data.serviceName }
    ).pipe(
      timeout(4_000),
      map(res => res?.resource ?? []),
      catchError(() => of([] as ScannedColumn[])),
      switchMap(scanned => {
        const scan = personalByScan(scanned);
        const masked = maskedByScan(scanned);
        const unseen = names.filter(name => !scan.has(name));
        return this.columnsOf(unseen).pipe(
          map(columns => {
            this.columnsUnknown.set(unseen.some(name => !columns.has(name)));
            return names.map(name => ({
              name,
              masked: masked.get(name) ?? new Set<string>(),
              personal:
                scan.get(name) ??
                (columns.get(name)?.filter(looksPersonal).length
                  ? (columns.get(name) ?? []).filter(looksPersonal)
                  : looksPersonal(name)
                    ? [name]
                    : []),
            }));
          })
        );
      })
    );
  }

  private columnsOf(tables: string[]): Observable<Map<string, string[]>> {
    const none = new Map<string, string[]>();
    if (!tables.length) return of(none);
    return this.get<{
      resource?: Array<{ name: string; field?: Array<{ name: string }> }>;
    }>(`${BASE_URL}/${encodeURIComponent(this.data.serviceName)}/_schema`, {
      ids: tables.slice(0, MOST_COLUMNS_READ).join(','),
    }).pipe(
      timeout(4_000),
      map(
        res =>
          new Map(
            (res?.resource ?? []).map(({ name, field }) => [
              name,
              (field ?? []).map(column => column.name),
            ])
          )
      ),
      catchError(() => of(none))
    );
  }

  /** MCP servers that already serve this API. */
  private loadServers(): void {
    this.quiet(
      this.get<{
        resource?: Array<{
          id: number;
          name: string;
          label?: string;
          isActive?: boolean;
          config?: {
            exposedServices?: string[] | null;
            allowApiKeyAuth?: boolean;
            scopeTools?: boolean;
          } | null;
        }>;
      }>(URLS.SYSTEM_SERVICE, { filter: "type='mcp'", limit: 0 })
    ).subscribe(res => {
      const servers = (res?.resource ?? [])
        .filter(
          ({ isActive, config }) =>
            isActive !== false &&
            (config?.exposedServices?.length
              ? config.exposedServices.includes(this.data.serviceName)
              : // Without a list, only a server that is not scoped has them all.
                config?.scopeTools === false)
        )
        .map(({ id, name, label, config }) => ({
          id,
          name,
          label: label || name,
          takesKeys: !!config?.allowApiKeyAuth,
        }));
      this.servers.set(servers);
      this.server.set(servers[0]?.id ?? null);
    });
  }

  /* ------------------------------- saving ------------------------------- */

  submit(): void {
    if (this.saving() || this.hasTables() === null) return;
    if (this.hasTables() && this.tables() === null) return;
    const choice = this.choice();
    const rows = grantRows(choice);
    const own = rows.filter(row => row.service_id === this.data.serviceId);
    this.submitted = true;
    this.rate.markAsTouched();
    this.nothingChosen.set(!own.length);
    if (this.limited && this.rate.invalid) this.editLimit.set(true);
    if (
      (this.name.invalid && !this.unsure()) ||
      !own.length ||
      (this.limited && this.rate.invalid)
    ) {
      this.focusProblem();
      return;
    }
    this.error.set(null);
    this.saving.set(true);
    const name = this.name.value.trim();
    // After a try without an answer, first look whether it did arrive.
    (this.unsure() ? this.find() : of(null))
      .pipe(
        switchMap(
          found =>
            found ??
            this.readNames().pipe(
              timeout(NAMES_MS),
              // The server has the last word on names when they cannot be read.
              catchError(() => of(null)),
              switchMap(() => {
                if (this.name.invalid) return of(null);
                return this.create(name, rows);
              })
            )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: ids => {
          this.saving.set(false);
          this.unsure.set(false);
          if (ids) this.finish(ids, choice, name);
          else this.focusProblem();
        },
        error: error => {
          this.saving.set(false);
          this.error.set(normalizeError(error));
          // While in doubt, a name in use may well be our own.
          if (!this.unsure()) this.quiet(this.readNames()).subscribe();
        },
      });
  }

  /** Role, access and key are made together, or none of them is. */
  private create(name: string, rows: unknown[]) {
    this.sending.set(true);
    return this.http
      .post<{
        resource: Array<{ id: number; appByRoleId?: Array<{ id: number }> }>;
      }>(
        `${URLS.ROLES}?fields=id&related=app_by_role_id`,
        {
          resource: [
            {
              name,
              is_active: true,
              role_service_access_by_role_id: rows,
              app_by_role_id: [
                { name, type: 0, is_active: true, api_key: this.apiKey },
              ],
            },
          ],
        },
        { context: silent() }
      )
      .pipe(
        timeout({
          each: ANSWER_MS,
          with: () => throwError(() => new HttpErrorResponse({ status: 0 })),
        }),
        switchMap(({ resource: [role] }) => {
          const keyId = role.appByRoleId?.[0]?.id;
          return keyId ? of({ roleId: role.id, keyId }) : this.found();
        }),
        catchError(error => {
          const { kind } = normalizeError(error);
          if (kind !== 'network' && kind !== 'server') {
            return throwError(() => error);
          }
          // No clear answer: the request may still have worked.
          this.unsure.set(true);
          return this.find().pipe(
            switchMap(found => found ?? throwError(() => error))
          );
        }),
        finalize(() => this.sending.set(false))
      );
  }

  /** What an earlier try made, or null. Fails when that cannot be told. */
  private find() {
    return this.get<{ resource?: Array<{ id: number; roleId: number }> }>(
      URLS.APP,
      { filter: `api_key='${this.apiKey}'`, fields: 'id,role_id' }
    ).pipe(
      timeout(ANSWER_MS),
      map(res => {
        const app = res?.resource?.[0];
        this.unsure.set(false);
        return app ? of({ keyId: app.id, roleId: app.roleId }) : null;
      })
    );
  }

  private found() {
    return this.find().pipe(
      switchMap(found => found ?? throwError(() => new Error('errors.unknown')))
    );
  }

  private get limited(): boolean {
    return this.limits() && this.period() !== 'none';
  }

  private get limit(): MadeAccess['limit'] {
    const period = this.period();
    return this.limits() && period !== 'none'
      ? { rate: Number(this.rate.value), period }
      : null;
  }

  private choice(): AccessChoice {
    const tables = (this.tables() ?? [])
      .map(({ name }) => name)
      .filter(name => this.chosen().has(name));
    return {
      serviceId: this.data.serviceId,
      hasTables: !!this.hasTables(),
      level: this.level(),
      tables,
      readOnly:
        this.level() === 'read'
          ? []
          : tables.filter(name => !this.changing().has(name)),
      everyTable: this.everyTable(),
      parts: this.partLevel(),
      agent: this.who() === 'agent',
      mcpServerId: this.who() === 'agent' ? this.server() : null,
    };
  }

  private finish(
    { keyId, roleId }: { keyId: number; roleId: number },
    choice: AccessChoice,
    keyName: string
  ): void {
    const personal = new Set(
      this.tables()
        ?.filter(t => t.personal.length)
        .map(({ name }) => name)
    );
    // A table to show around: nothing personal in it, a name that reads well.
    const shareable = choice.tables.filter(name => !personal.has(name));
    const example =
      shareable.find(name => /^\w+$/.test(name)) ??
      shareable[0] ??
      choice.tables[0];
    this.made.set({
      ...this.data,
      keyId,
      roleId,
      keyName,
      apiKey: this.apiKey,
      level: choice.level,
      hasTables: choice.hasTables,
      tables: choice.tables,
      readOnly: choice.readOnly ?? [],
      everyTable: choice.everyTable,
      parts: choice.parts,
      exposed: [
        ...new Set(choice.tables.flatMap(name => this.bare().get(name) ?? [])),
      ],
      call: exampleCall(choice, this.data.serviceName, example),
      agent: choice.agent,
      server: choice.agent
        ? this.servers().find(({ id }) => id === this.server())
        : undefined,
      limit: this.limit,
    });
    // Pages behind the dialog show the new key at once.
    this.callers.all(true).subscribe({ error: () => undefined });
    // The form took the focus with it.
    setTimeout(() => this.title?.nativeElement.focus());
  }

  private focusProblem(): void {
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(
          'input.ng-invalid, .tables.missing input[type="checkbox"]'
        )
        ?.focus()
    );
  }

  headline = headlineOf;
}

@Injectable({ providedIn: 'root' })
export class DfGiveAccessDialog {
  private dialog = inject(MatDialog);

  /** Emits once, on close: what was made, or undefined. */
  open(data: GiveAccessData): Observable<GiveAccessResult | undefined> {
    return this.dialog
      .open<DfGiveAccessComponent, GiveAccessData, GiveAccessResult>(
        DfGiveAccessComponent,
        {
          data,
          width: '640px',
          maxWidth: 'calc(100vw - 24px)',
          // Closing goes through the component, so the result is not lost.
          disableClose: true,
          restoreFocus: dialogOpener(),
        }
      )
      .afterClosed();
  }
}
