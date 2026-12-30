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
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import {
  TranslocoPipe,
  TranslocoService,
  provideTranslocoScope,
} from '@ngneat/transloco';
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
import { DfDecisionsService } from '../decisions/df-decisions.service';
import { realOf } from '../decisions/decisions.logic';
import { DfAlertComponent } from '../components/df-alert/df-alert.component';
import {
  DfSearchPipe,
  DfSelectSearchComponent,
} from '../components/df-select-search/df-select-search.component';
import { DfDisclosureComponent } from '../components/df-disclosure/df-disclosure.component';
import { DfErrorDetailComponent } from '../components/df-error-detail/df-error-detail.component';
import { DfSkeletonComponent } from '../components/df-skeleton/df-skeleton.component';
import { BASE_URL, URLS } from '../constants/urls';
import { DfPaywallService } from '../services/df-paywall.service';
import { AppError, headlineOf, normalizeError } from '../utilities/app-error';
import { parseDfDate } from '../utilities/access-usage';
import { generateApiKey } from '../utilities/hash';
import { silent } from '../utilities/http-contexts';
import { SAMPLE_NAME } from '../sample/sample-name';
import { VERB, canCall } from './access-rule';
import { mostSensitiveFirst } from './most-sensitive';
import { Caller, GiveAccessData, GiveAccessResult } from './access.types';
import { rowsToAdd } from './add-grants';
import { RoleRow } from './allow-table.logic';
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
  GrantRow,
  Part,
  exampleCall,
  freeName,
  grantRows,
  nameTaken,
} from './give-access.logic';
import { firstNames, sharedWith } from './sharing';
import { newKeyGets, stateOf } from './values-state';
import {
  STAND_INS,
  looksPersonal,
  personalByScan,
  withAlike,
} from './personal-data';
import { DfSnackbarService } from '../services/df-snackbar.service';
import type { MaskFormat } from 'src/app/adf-data-masking/data-masking.catalog';
import { DfGivenRecordComponent } from '../rehearsal/df-given-record.component';
import type { Picked } from '../rehearsal/df-record.component';
import { alsoMaskedIn, sideOf } from '../rehearsal/record-rows';
import { writesKey } from '../rehearsal/rehearsal.logic';
import type { FormatChange } from '../rehearsal/rehearsal.types';
import {
  Decisions,
  DfPersonalColumnsService,
} from './df-personal-columns.service';
import {
  ColumnRef,
  ColumnValues,
  DfRealValuesService,
  Previous,
  RealValues,
  Values,
  callerOf,
  movesWith,
  columnsFor,
  ruleFor,
} from './df-real-values.service';
import { FOR_AGENT } from './agent-mark';
import {
  Picks,
  apartIn,
  linkNotes,
  linkedKeys,
  mended,
  pickedColumns,
  withPick,
} from './column-picks';
import { DfDecideColumnsComponent } from './df-decide-columns.component';
import { DfValuesChoiceComponent } from './df-values-choice.component';
import {
  Decided,
  RecordTable,
  ScannedValue,
  toColumn,
  withDecision,
  decidedByForm,
} from './one-record';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';
import { wayOf } from './what-arrives';

interface TableChoice {
  name: string;
  /** Columns that look personal, or the table itself by its name. */
  personal: string[];
  /** What a scan said about them. Masking covers no others. */
  scan: ScannedValue[];
}

/** What was made, or found again after a lost answer. */
type Made = { keyId: number; roleId: number; madeAt?: Date | null };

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

const WRITES = ['POST', 'PUT', 'PATCH'] as const;

/**
 * "Give access": one form that makes the role, its access rows, the key and
 * the rate limit, or gives more to a key that exists, and then hands the key
 * over.
 */
@Component({
  selector: 'df-give-access',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('rehearsal')],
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
    DfSearchPipe,
    DfSelectSearchComponent,
    DfSkeletonComponent,
    DfDecideColumnsComponent,
    DfGivenRecordComponent,
    DfValuesChoiceComponent,
  ],
})
export class DfGiveAccessComponent implements OnInit {
  readonly data = inject<GiveAccessData>(MAT_DIALOG_DATA);
  private ref =
    inject<MatDialogRef<DfGiveAccessComponent, GiveAccessResult>>(MatDialogRef);
  private http = inject(HttpClient);
  private paid = inject(DfPaidReadsService);
  private transloco = inject(TranslocoService);
  private paywall = inject(DfPaywallService);
  private callers = inject(DfCallersService);
  private service = inject(DfRealValuesService);
  private decided = inject(DfDecisionsService);
  private columns = inject(DfPersonalColumnsService);
  private snackbar = inject(DfSnackbarService);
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
  /** "claims", "5 tables", "every table": what can be read. */
  readonly what = computed(() => {
    const made = this.made();
    if (!made) return '';
    const { tables, everyTable, hasTables } = made;
    if (!hasTables || (!everyTable && !tables.length)) {
      return made.serviceLabel || made.serviceName;
    }
    return everyTable
      ? this.transloco.translate('giveAccess.what.every')
      : this.named(tables);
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
    if (made?.before) {
      return `giveAccess.can.now.${made.readOnly.length ? 'some' : ''}${made.level}`;
    }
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
  /** Keys that work and could get more. */
  readonly keys = signal<Caller[]>([]);
  /** The key that gets more; null makes a new one. */
  readonly target = signal<Caller | null>(null);
  readonly targetShared = computed(() => {
    const target = this.target();
    if (!target) return '';
    const others = this.others();
    return others.length
      ? firstNames(others)
      : sharedWith(this.keys(), target.roleId, target.keyId);
  });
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
  /** Who gets what; null when that could not be read. */
  readonly known = signal<RealValues | null | undefined>(undefined);
  readonly decisions = signal<Decisions | null>(null);
  readonly values = signal<Values>('masked');
  /** Columns that get something else than `values`. */
  readonly picks = signal<Picks>(new Map());
  /** "table.column" -> the form it will come in, for everybody. */
  private readonly forms = signal<ReadonlyMap<string, MaskFormat>>(new Map());
  readonly scanning = signal(false);
  /** Tables that are being looked at, and those that were asked for. */
  readonly checking = signal<ReadonlySet<string>>(new Set());
  private asked = new Set<string>();
  /** Tables whose columns somebody opened or closed. */
  private readonly folded = signal<ReadonlyMap<string, boolean>>(new Map());
  /** Tables with a column that somebody decided about in this form. */
  private readonly decidedIn = signal<ReadonlySet<string>>(new Set());
  /** Columns that nobody had expected before the scan. */
  readonly alsoFound = signal<ReadonlySet<string>>(new Set());
  /** Columns that looked personal and that the scan did not take for that. */
  readonly notFound = signal('');
  readonly nameText = signal('');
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
  /** The key is there and stopped, because its mask is not set yet. */
  readonly halfway = signal(false);
  readonly made = signal<MadeAccess | null>(null);

  /** Read or change is chosen for each table; without tables, for all. */
  readonly perTable = computed(
    () => !!this.hasTables() && !!this.tables()?.length
  );
  /** What the chosen key can do already, by table. */
  readonly held = computed(() => {
    const target = this.target();
    const read = new Set<string>();
    const write = new Set<string>();
    if (!target) return { read, write };
    const service = this.data.serviceName;
    for (const { name } of this.tables() ?? []) {
      const list = `_table/${name}`;
      const may = (verb: keyof typeof VERB) =>
        canCall(target.rows, service, verb, list) &&
        canCall(target.rows, service, verb, `${list}/1`);
      if (may('GET')) read.add(name);
      if (WRITES.every(may)) write.add(name);
    }
    return { read, write };
  });
  readonly mayChange = computed(() =>
    this.perTable()
      ? [...this.chosen()].some(name => this.changing().has(name))
      : this.change()
  );
  readonly level = computed<AccessLevel>(() =>
    !this.mayChange() ? 'read' : this.mayDelete() ? 'delete' : 'change'
  );
  readonly reads = (table: string) =>
    this.chosen().has(table) || this.held().read.has(table);
  readonly writes = (table: string) =>
    (this.chosen().has(table) && this.changing().has(table)) ||
    this.held().write.has(table);
  readonly readCount = computed(
    () => (this.tables() ?? []).filter(({ name }) => this.reads(name)).length
  );
  readonly allChanging = computed(
    () =>
      this.matching().length > 0 &&
      this.matching().every(({ name }) => this.writes(name))
  );
  readonly someChanging = computed(
    () =>
      !this.allChanging() &&
      this.matching().some(({ name }) => this.writes(name))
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
  /** Some of them only have a column whose name says so. */
  readonly personalByName = computed(() =>
    (this.tables() ?? []).some(t => t.personal.length && !t.scan.length)
  );
  /** The ticked tables with personal data in them. */
  readonly personalChosen = computed((): RecordTable[] =>
    (this.tables() ?? [])
      .filter(
        ({ name, personal }) => this.chosen().has(name) && personal.length
      )
      .map(({ name, personal, scan }) => ({
        name,
        columns: personal
          .filter(column => scan.length || column !== name)
          .map(column => {
            const found = scan.find(c => c.column === column);
            return found ? toColumn(found) : { name: column };
          }),
        unscanned: !scan.length,
      }))
  );
  /** The same with those where nothing personal is left since somebody said
   *  so here, which they can take back. */
  readonly recordTables = computed((): RecordTable[] => [
    ...this.personalChosen(),
    ...(this.tables() ?? [])
      .filter(
        ({ name, personal }) =>
          !personal.length &&
          this.chosen().has(name) &&
          this.decidedIn().has(name)
      )
      .map(({ name }) => ({ name, columns: [], unscanned: false })),
  ]);
  /** What the server says of the key that gets more. */
  private readonly caller = computed(() => {
    const known = this.known();
    const key = this.target()?.keyId;
    return known && key ? callerOf(known, { key }) : null;
  });
  /** Everybody whose values change with those of the chosen key. */
  readonly others = computed(() => this.caller()?.sharedWith ?? []);
  readonly offersValues = computed(
    () =>
      !!this.known()?.canSet &&
      this.personalChosen().length > 0 &&
      (!this.target() || !!this.caller())
  );
  /** Something is ticked, and what it holds or whether that can be masked is
   *  not known yet. */
  readonly valuesPending = computed(
    () =>
      this.checking().size > 0 ||
      (this.personalChosen().length > 0 && this.known() === undefined)
  );
  /** Ticked table -> its personal columns, as they go out by this form. */
  readonly listed = computed(() => {
    const notes = this.linkNotes();
    const fresh = this.alsoFound();
    return new Map(
      this.recordTables()
        .filter(({ name }) => !this.checking().has(name))
        .map(({ name, columns }) => {
          const own = <T>(map: Iterable<readonly [string, T]>) =>
            [...map]
              .filter(([id]) => id.startsWith(`${name}.`))
              .map(
                ([id, value]) => [id.slice(name.length + 1), value] as const
              );
          return [
            name,
            {
              columns,
              real: new Set(this.bare().get(name) ?? []),
              formats: new Map(own(this.forms())),
              apart: new Map(own(this.apart())),
              same: new Map(own(this.sameIds())),
              notes: new Map(own(notes)),
              fresh: new Set(
                own([...fresh].map(id => [id, true] as const)).map(([id]) => id)
              ),
            },
          ] as const;
        })
    );
  });
  /** Keys that no longer match each other, by the forms chosen here. */
  private readonly apart = computed(() =>
    apartIn(
      new Map(
        this.personalChosen().flatMap(({ name, columns }) =>
          columns
            .filter(({ format }) => format)
            .map(c => {
              const id = `${name}.${c.name}`;
              return [
                id,
                this.valuesOf(name, c.name) === 'masked'
                  ? (this.forms().get(id) ?? c.format ?? null)
                  : null,
              ] as const;
            })
        )
      ),
      this.linked()
    )
  );
  /** Of keys that come with the same stand-in in tables it can read. */
  private readonly sameIds = computed(() => {
    const service = this.data.serviceName;
    const formats = new Map(
      this.personalChosen().flatMap(({ name, columns }) =>
        columns
          .filter(c => this.valuesOf(name, c.name) === 'masked')
          .map(c => {
            const id = `${name}.${c.name}`;
            return [id, this.forms().get(id) ?? c.format] as const;
          })
      )
    );
    return new Map(
      [...formats].flatMap(([id, format]) => {
        if (!STAND_INS.includes(format)) return [];
        const same = (this.linked().get(id) ?? []).filter(
          other => formats.get(other) === format
        );
        return same.length
          ? [[id, same.map(other => `${service}.${other}`)] as const]
          : [];
      })
    );
  });
  readonly alsoGetMasked = computed(() => {
    const known = this.known();
    return known
      ? alsoMaskedIn(known, this.caller())
      : new Map<string, string>();
  });
  /** What happens to a masked value that comes back in a write. */
  readonly writesMasked = computed(() => {
    if (!this.offersValues()) return '';
    const empty = this.personalChosen().flatMap(({ name, columns }) =>
      this.writes(name)
        ? columns
            .filter(c => this.valuesOf(name, c.name) === 'masked')
            .map(
              c =>
                sideOf('masked', c, this.forms().get(`${name}.${c.name}`))
                  .json === null
            )
        : []
    );
    return empty.length ? writesKey(empty) : '';
  });
  /** What all of them get, or null where they differ. */
  readonly allValues = computed((): Values | null => {
    const all = this.eachValue();
    return all.size === 1 ? [...all][0] : null;
  });
  readonly summary = computed(() => {
    const columns = [...this.listed()].flatMap(([, { columns, real }]) =>
      columns.map(({ name }) => real.has(name))
    );
    const masked = columns.filter(real => !real).length;
    return {
      key: `giveAccess.columns.${
        !masked ? 'sumNone' : masked === columns.length ? 'sumAll' : 'sum'
      }`,
      params: {
        count: columns.length,
        masked,
        name:
          this.target()?.name ||
          this.nameText() ||
          this.transloco.translate('giveAccess.columns.thisKey'),
      },
    };
  });
  /** What a masked key gets as stored all the same. Administrators read every
   *  table, so their list has the columns of all. */
  readonly undecided = computed((): ColumnRef[] => {
    if (this.allValues() === 'real') return [];
    const listed = this.listed();
    return (this.known()?.callers ?? [])
      .filter(({ kind }) => kind === 'admins')
      .flatMap(admins => stateOf(admins, this.data.serviceName).check)
      .filter(
        ({ table, column }) =>
          this.chosen().has(table) &&
          !listed.get(table)?.columns.some(({ name }) => name === column)
      );
  });
  /** They are listed, to be decided right here. */
  readonly checksOpen = signal(false);

  /** Somebody decided about columns: what is personal and who gets it. */
  readAgain(): void {
    this.quiet(this.service.read(true)).subscribe(known =>
      this.known.set(known)
    );
    const names = (this.tables() ?? []).map(({ name }) => name);
    this.quiet(this.withPersonal(names)).subscribe(tables => {
      if (tables?.length) this.tables.set(tables);
    });
  }
  /** The others change only when the choice is not what they get now. */
  readonly sharedValues = computed(() => {
    const known = this.known();
    const caller = this.caller();
    if (!known || !caller || !this.offersValues()) return '';
    const change = (
      this.byColumn()
        ? this.personalChosen().flatMap(({ name, columns }) =>
            columns.map(c => this.valuesOf(name, c.name))
          )
        : [this.values()]
    ).find(values => values !== caller.values);
    return change ? firstNames(movesWith(known, caller, change)) : '';
  });
  readonly needsScan = computed(() =>
    this.personalChosen().some(
      ({ name, unscanned, columns }) =>
        (unscanned || !!this.decisions()?.neverScanned) &&
        (columns.length
          ? columns.some(c => this.valuesOf(name, c.name) === 'masked')
          : this.values() === 'masked')
    )
  );
  /** What the key would get if nobody chose. */
  private readonly now = computed(() => {
    const known = this.known();
    const key = this.target()?.keyId;
    if (!known) return null;
    return key ? ruleFor(known, { key }) : { values: known.newKeys };
  });
  /** Real values are given by whoever may, once something masks them. */
  readonly realLocked = computed(
    () => this.known()?.canGrant === false && this.now()?.values !== 'real'
  );
  /** Single columns can be chosen, and nothing else of a key changes. */
  readonly byColumn = computed(() => !!this.known()?.byColumn);
  private readonly linked = computed(() =>
    linkedKeys((this.tables() ?? []).flatMap(({ scan }) => scan))
  );
  readonly linkNotes = computed(() =>
    linkNotes(this.picks(), this.linked(), id =>
      this.reads(id.slice(0, id.lastIndexOf('.')))
    )
  );
  private readonly valuesOf = (table: string, column: string): Values =>
    this.picks().get(`${table}.${column}`) ?? this.values();
  /** The button names what goes out. */
  private readonly eachValue = computed(
    () =>
      new Set(
        this.personalChosen().flatMap(({ name, columns }) =>
          columns.length
            ? columns.map(column => this.valuesOf(name, column.name))
            : [this.values()]
        )
      )
  );
  readonly submitKey = computed(() => {
    if (!this.offersValues()) return 'giveAccess.submit';
    const all = this.eachValue();
    return all.size === 1
      ? `giveAccess.submit${all.has('masked') ? 'Masked' : 'Real'}`
      : 'giveAccess.submit';
  });
  /** What a key that exists gets masked besides the ticked tables. */
  readonly alsoMasked = computed(() =>
    firstNames(
      (this.byColumn() ? [] : (this.caller()?.reads ?? []))
        .filter(
          ({ service, table, columns }) =>
            columns.some(({ gets }) => gets === 'real') &&
            (service !== this.data.serviceName || !this.chosen().has(table))
        )
        .map(({ service, table }) =>
          service === this.data.serviceName ? table : `${service}/${table}`
        )
    )
  );
  /** Ending a mask counts for everything the key reads. */
  readonly alsoReal = computed(
    () =>
      !this.byColumn() &&
      this.values() === 'real' &&
      this.caller()?.values === 'masked'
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
      this.matching().every(({ name }) => this.reads(name))
  );
  readonly someMatching = computed(
    () =>
      !this.allMatching() &&
      this.matching().some(({ name }) => this.reads(name))
  );
  /** Tables that do not exist yet can only come along with all the others. */
  readonly offerNew = computed(
    () =>
      this.tables() !== null &&
      // With a key that exists, rows for single tables stay in charge of them.
      (this.target()
        ? !this.tables()?.length
        : this.chosen().size === (this.tables()?.length ?? 0))
  );
  readonly everyTable = computed(() => this.offerNew() && this.alsoNew());

  /** Kept for every try, so that a second one finds what the first one made. */
  private apiKey = generateApiKey();
  private stopped: Made | null = null;
  private touched = false;
  private submitted = false;

  ngOnInit(): void {
    this.quiet(this.readNames()).subscribe();
    this.quiet(this.callers.all()).subscribe(keys =>
      this.keys.set(
        (keys ?? []).filter(
          key =>
            key.roleId !== null &&
            key.active &&
            key.roleActive &&
            key.accessKnown !== false
        )
      )
    );
    this.paywall
      .activatePaywall(['limit'])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(locked => this.limits.set(!locked));
    this.quiet(this.service.read(true)).subscribe(known => {
      this.known.set(known);
      this.startValues();
    });
    this.quiet(this.columns.decisions()).subscribe(decisions => {
      this.decisions.set(decisions);
      this.lookAtTicked();
    });
    this.name.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(name => this.nameText.set(name.trim()));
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
    if (!made && this.halfway()) this.removeStopped();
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

  /** 0 is the choice to make a new one. */
  chooseKey(id: number): void {
    this.setTarget(this.keys().find(({ keyId }) => keyId === id) ?? null);
  }

  setTarget(target: Caller | null): void {
    this.touched = true;
    this.nothingChosen.set(false);
    this.error.set(null);
    this.target.set(target);
    // What it has already is ticked for good; the rest is chosen anew.
    this.chosen.set(new Set());
    this.changing.set(new Set());
    this.alsoNew.set(false);
    this.partLevel.set({ schema: 'none', proc: 'none', func: 'none' });
    this.values.set('masked');
    this.notFound.set('');
    this.alsoFound.set(new Set());
    this.startValues();
  }

  /** Counts for everybody, so it is on the server already. */
  noteDecision(decision: Decided): void {
    const { table, column, personal } = decision;
    this.touched = true;
    this.alsoFound.set(new Set());
    this.decidedIn.update(names => new Set(names).add(table));
    this.tables.update(
      tables =>
        tables?.map(entry =>
          entry.name === table
            ? {
                ...entry,
                personal: withDecision(
                  entry.personal,
                  decision,
                  name => name,
                  column.name
                ),
                scan: entry.scan.map(found =>
                  found.column === column.name
                    ? { ...found, verdict: personal ? 'review' : 'clear' }
                    : found
                ),
              }
            : entry
        ) ?? null
    );
  }

  isOpen(table: string): boolean {
    // What nobody expected is shown, the rest when somebody asks: the tables
    // are what is chosen here.
    return (
      this.folded().get(table) ??
      [...this.alsoFound()].some(id => id.startsWith(`${table}.`))
    );
  }

  /** How the personal columns of a table go out, while they are folded: so
   *  many each way, and one word where it is the same for all. */
  comesAs({
    name,
    personal,
    scan,
  }: TableChoice): Array<{ key: string; n: number }> {
    const real = new Set(this.bare().get(name) ?? []);
    const count = { stored: 0, covered: 0, nothing: 0, held: 0 };
    for (const column of personal) {
      const found = scan.find(one => one.column === column);
      const way = real.has(column)
        ? 'stored'
        : found?.verdict === 'review'
          ? 'held'
          : wayOf({
              gets: 'masked',
              format: found?.format,
              example: found?.example,
            });
      count[way]++;
    }
    const some = Object.entries(count).filter(([, n]) => n);
    return some.length === 1
      ? [{ key: some[0][0], n: 0 }]
      : some
          .filter(([key]) => key !== 'stored')
          .map(([key, n]) => ({ key: `${key}Some`, n }));
  }

  setOpen(table: string, open: boolean): void {
    this.folded.update(folded => new Map(folded).set(table, open));
  }

  /** The list of personal columns is whole before somebody decides by it. */
  private lookAtTicked(): void {
    const names = [...this.chosen()].filter(name => !this.asked.has(name));
    if (!names.length || !this.decisions()?.scansTables) return;
    names.forEach(name => this.asked.add(name));
    this.checking.update(checking => withNames(checking, names, true));
    this.columns
      .look(this.data.serviceName, names)
      .pipe(
        finalize(() =>
          this.checking.update(checking => withNames(checking, names, false))
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: ({ columns: found, failed }) => {
          const known = (this.tables() ?? []).flatMap(({ scan }) => scan);
          const columns = withAlike(found, [...found, ...known]);
          const seen = names.filter(name => !failed.includes(name));
          const scan = personalByScan(columns);
          this.tables.update(
            tables =>
              tables?.map(entry =>
                seen.includes(entry.name)
                  ? {
                      name: entry.name,
                      scan: columns.filter(({ table }) => table === entry.name),
                      personal: scan.get(entry.name) ?? [],
                    }
                  : entry
              ) ?? null
          );
          if (failed.length) this.columnsUnknown.set(true);
        },
        // What the names of the columns say stays, and the button scans.
        error: () => this.columnsUnknown.set(true),
      });
  }

  setValues(values: Values): void {
    this.touched = true;
    this.values.set(values);
    this.picks.set(new Map());
  }

  setPick(table: string, { row, values, format }: Picked): void {
    this.touched = true;
    const column = row.name;
    if (format) {
      this.forms.update(forms => {
        const all = new Map(forms).set(`${table}.${column}`, format);
        if (row.column?.format === format) all.delete(`${table}.${column}`);
        return all;
      });
    }
    this.picks.update(picks =>
      withPick(picks, `${table}.${column}`, values, this.linked())
    );
  }

  /** Makes the keys of one record match again. */
  mend(table: string, column: string): void {
    this.touched = true;
    const id = `${table}.${column}`;
    this.picks.update(picks => withPick(picks, id, 'masked', this.linked()));
    this.forms.update(forms =>
      mended(forms, id, this.linked(), one =>
        this.personalChosen()
          .find(({ name }) => one.startsWith(`${name}.`))
          ?.columns.find(({ name }) => one.endsWith(`.${name}`))
      )
    );
  }

  /** Masked, unless that would change what others get. */
  private startValues(): void {
    this.picks.set(new Map());
    this.values.set(
      this.others().length && !this.byColumn()
        ? (this.caller()?.values ?? 'masked')
        : 'masked'
    );
  }

  setChange(change: boolean): void {
    this.touched = true;
    this.change.set(change);
  }

  /** Whoever may write may read as well. */
  setChanging(names: string[], on: boolean): void {
    this.touched = true;
    const { read, write } = this.held();
    const open = names.filter(name => !write.has(name));
    this.changing.update(changing => withNames(changing, open, on));
    if (on) this.pick(open, true);
    // Reading alone is nothing new for these.
    else
      this.chosen.update(c =>
        withNames(
          c,
          open.filter(n => read.has(n)),
          false
        )
      );
  }

  changeMatching(on: boolean): void {
    this.setChanging(
      this.matching().map(({ name }) => name),
      on
    );
  }

  toggle(table: string, on: boolean): void {
    this.setReading([table], on);
  }

  toggleMatching(on: boolean): void {
    this.setReading(
      this.matching().map(({ name }) => name),
      on
    );
  }

  private setReading(names: string[], on: boolean): void {
    const open = names.filter(name => !this.held().read.has(name));
    if (!on) this.changing.update(c => withNames(c, open, false));
    this.pick(open, on);
  }

  private pick(names: string[], on: boolean): void {
    this.touched = true;
    this.nothingChosen.set(false);
    this.chosen.update(chosen => withNames(chosen, names, on));
    this.lookAtTicked();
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

  trackByKey = (_: number, { keyId }: Caller) => keyId;
  trackByName = (_: number, table: TableChoice) => table.name;

  /** The personal columns whose values the key would really get. */
  readonly bare = computed(() => {
    const choice = this.offersValues() ? this.values() : null;
    return new Map(
      (this.tables() ?? []).map(table => {
        const { name, scan } = table;
        const asked =
          choice &&
          (this.chosen().has(name) ||
            (choice === 'masked' &&
              !this.byColumn() &&
              this.held().read.has(name)));
        return [
          name,
          asked && (choice === 'real' || scan.length)
            ? table.personal.filter(
                column => this.valuesOf(name, column) === 'real'
              )
            : this.realOf(table, this.target()?.keyId),
        ];
      })
    );
  });

  /** The personal columns that a key gets as they are; without a key, what a
   *  new one gets. When that is not known, nothing is said to be masked. */
  private realOf({ name, personal, scan }: TableChoice, key?: number) {
    const known = this.known() ?? null;
    const seen = personal.map(column => ({
      ...scan.find(found => found.column === column),
      name: column,
      byName: !scan.some(found => found.column === column),
    }));
    const service = this.data.serviceName;
    const gets = key
      ? columnsFor(known, { key }, service, name, seen)
      : new Map(
          seen
            .filter(({ byName }) => !byName)
            .map(
              ({ name: column }) =>
                [
                  column,
                  known
                    ? newKeyGets(known, { service, table: name, column })
                    : undefined,
                ] as const
            )
        );
    return personal.filter(column => gets.get(column) !== 'masked');
  }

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
    this.paid
      .ask([this.data.serviceName])
      .pipe(
        switchMap(may =>
          may
            ? this.get<{ resource?: string[] }>(
                `${BASE_URL}/${service}/_table`,
                { as_list: 'true' }
              )
            : throwError(() => new Error('charged.held'))
        ),
        switchMap(res => this.withPersonal(res?.resource ?? [])),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: tables => {
          this.tables.set(tables);
          // Access is what somebody ticks, not what they forget to untick. The
          // sample has nobody's data in it, so there a start is a help.
          if (this.target()) return;
          this.chosen.set(
            new Set(
              tables
                .map(({ name }) => name)
                .filter(
                  name =>
                    name === this.data.table &&
                    this.data.serviceName.startsWith(SAMPLE_NAME)
                )
            )
          );
          this.lookAtTicked();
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
    return this.get<{ resource?: ScannedValue[] }>(
      `${URLS.SYSTEM}/data_masking/column`,
      { service: this.data.serviceName }
    ).pipe(
      timeout(4_000),
      map(res => withAlike(res?.resource ?? [])),
      catchError(() => of([] as ScannedValue[])),
      switchMap(scanned => {
        const scan = personalByScan(scanned);
        const unseen = names.filter(name => !scan.has(name));
        return this.columnsOf(unseen).pipe(
          map(columns => {
            this.columnsUnknown.set(unseen.some(name => !columns.has(name)));
            return names.map(name => ({
              name,
              scan: scanned.filter(({ table }) => table === name),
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
    // The choice is about to appear, and nothing goes out before it.
    if (this.valuesPending()) return;
    const choice = this.choice();
    const rows = grantRows(choice);
    const own = rows.filter(row => row.service_id === this.data.serviceId);
    const target = this.target();
    this.submitted = true;
    this.rate.markAsTouched();
    this.nothingChosen.set(!own.length);
    if (this.limited && this.rate.invalid) this.editLimit.set(true);
    if (
      (!target && this.name.invalid && !this.unsure()) ||
      !own.length ||
      (this.limited && this.rate.invalid)
    ) {
      this.focusProblem();
      return;
    }
    this.error.set(null);
    this.saving.set(true);
    if (this.offersValues() && this.needsScan()) return this.scanFirst();
    const values = this.offersValues() ? this.values() : null;
    if (target) return this.giveMore(target, choice, rows, values);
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
                return this.create(name, rows, !this.sets(values));
              })
            )
        ),
        switchMap(ids => (ids ? this.settle(ids, values) : of(null))),
        // Not between the steps: a half-made key is not to be left behind.
        finalize(() => this.sending.set(false)),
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

  /** Before a mask is promised, the server has to know what to mask. */
  scanFirst(andSend = true): void {
    if (this.scanning()) return;
    const before = this.personalChosen();
    const known = new Set(
      before.flatMap(({ name, columns }) =>
        columns.map(column => `${name}.${column.name}`)
      )
    );
    const guessed = before
      .filter(({ unscanned }) => unscanned)
      .flatMap(({ name, columns }) =>
        columns.map(column => ({ table: name, column: column.name }))
      );
    this.saving.set(true);
    this.scanning.set(true);
    this.error.set(null);
    this.columns
      .scan(this.data.serviceName)
      .pipe(
        switchMap(() =>
          forkJoin([
            this.withPersonal((this.tables() ?? []).map(({ name }) => name)),
            // The first scan of a server changes its mode.
            this.service.read(true),
          ])
        ),
        finalize(() => {
          this.scanning.set(false);
          this.saving.set(false);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: ([tables, values]) => {
          this.tables.set(tables);
          if (values) this.known.set(values);
          this.decisions.update(d => d && { ...d, neverScanned: false });
          const missed = guessed.filter(
            ({ table, column }) =>
              !tables.find(t => t.name === table)?.personal.includes(column)
          );
          this.notFound.set(
            missed.map(({ table, column }) => `${table}.${column}`).join(', ')
          );
          const more = this.personalChosen()
            .flatMap(({ name, columns }) =>
              columns.map(column => `${name}.${column.name}`)
            )
            .filter(column => !known.has(column));
          this.alsoFound.set(new Set(more));
          // Somebody asked for a mask. What it covers they see first, and
          // without one they decide again.
          if (missed.length || more.length || !andSend) {
            if (more.length) this.showValues();
            return;
          }
          if (this.needsScan()) {
            this.error.set(
              normalizeError(new Error('giveAccess.values.scanFailed'))
            );
            return;
          }
          setTimeout(() => this.submit());
        },
        error: error => this.error.set(normalizeError(error)),
      });
  }

  private showValues(): void {
    setTimeout(() => {
      const section = this.host.nativeElement.querySelector<HTMLElement>(
        '[data-testid="give-access-values"]'
      );
      section?.scrollIntoView?.({ block: 'nearest' });
      section?.focus({ preventScroll: true });
    });
  }

  /** The personal columns of the ticked tables, with the keys they are linked
   *  to; for a key that exists, all of them. */
  private chosenColumns(general: Values): ColumnValues[] {
    if (!this.byColumn()) return [];
    const picks = new Map(this.picks());
    const target = !!this.target();
    const named = new Set<string>();
    for (const { name, columns } of this.personalChosen()) {
      for (const column of columns) {
        const id = `${name}.${column.name}`;
        named.add(id);
        if (target) picks.set(id, this.valuesOf(name, column.name));
      }
    }
    return pickedColumns(
      this.data.serviceName,
      [...picks].filter(
        ([id]) =>
          named.has(id) ||
          (this.linkNotes().has(id) &&
            this.reads(id.slice(0, id.lastIndexOf('.'))))
      ),
      general
    ).filter(({ values }) => target || values);
  }

  /** The chosen forms of what comes masked. */
  private chosenFormats(): FormatChange[] {
    const service = this.data.serviceName;
    return this.personalChosen().flatMap(({ name: table, columns }) =>
      columns.flatMap(known => {
        const { name: column, id, ownFormat } = known;
        const format = this.forms().get(`${table}.${column}`);
        return id && format && this.valuesOf(table, column) === 'masked'
          ? [
              {
                service,
                table,
                column,
                id,
                format,
                was: ownFormat ?? null,
                ...decidedByForm(known),
              },
            ]
          : [];
      })
    );
  }

  /** Something has to be masked before the key may work. */
  private sets(values: Values | null): boolean {
    return (
      values === 'masked' || (!!values && this.chosenColumns(values).length > 0)
    );
  }

  /** A key that has to be masked works only once the server says that it is. */
  private settle(ids: Made, values: Values | null): Observable<Made> {
    if (!values) return of(ids);
    if (!this.sets(values)) {
      return this.giveReal(ids.keyId).pipe(map(() => ids));
    }
    this.sending.set(true);
    return this.setValuesOf(ids.keyId, values, this.chosenColumns(values)).pipe(
      switchMap(() =>
        this.http.patch(
          `${URLS.APP}/${ids.keyId}`,
          { is_active: true },
          { context: silent() }
        )
      ),
      timeout(ANSWER_MS),
      // Of a key that is off, the server names no single columns.
      switchMap(() =>
        this.service.read(true).pipe(
          tap(now => this.known.set(now)),
          map(() => {
            this.halfway.set(false);
            return ids;
          })
        )
      ),
      catchError(error => {
        this.halfway.set(true);
        // The next try looks for the key first.
        this.unsure.set(true);
        this.stopped = ids;
        return throwError(() => error);
      })
    );
  }

  private setValuesOf(
    keyId: number,
    values?: Values,
    columns: ColumnValues[] = []
  ) {
    const formats = this.chosenFormats();
    return this.service
      .set(
        [
          {
            kind: 'key',
            id: `${keyId}`,
            ...(values && { values }),
            ...(columns.length && { columns }),
          },
        ],
        ...(formats.length ? ([{ formats }] as const) : [])
      )
      .pipe(tap(({ now }) => this.known.set(now)));
  }

  /** Where it is refused, the key works and stays masked; the next page says
   *  what it really gets. */
  private giveReal(keyId: number): Observable<unknown> {
    return this.service.read(true).pipe(
      switchMap(known => {
        const rule = known && ruleFor(known, { key: keyId });
        if (rule?.values === 'real' && !rule.exceptRestricted) {
          this.known.set(known);
          const caller = known && callerOf(known, { key: keyId });
          if (caller) this.decided.noteOpened(caller, realOf(caller));
          return of(null);
        }
        return this.setValuesOf(keyId, 'real');
      }),
      catchError((error: unknown) => {
        this.snackbar.openSnackBar(normalizeError(error).message, 'error');
        return of(null);
      })
    );
  }

  /** Cancel means that nothing was made. The key has never worked. */
  private removeStopped(): void {
    const { stopped } = this;
    if (!stopped) return;
    const remove = (url: string, id: number) =>
      this.http.delete(`${url}/${id}`, { context: silent() });
    remove(URLS.APP, stopped.keyId)
      .pipe(switchMap(() => remove(URLS.ROLES, stopped.roleId)))
      .subscribe({
        error: () =>
          this.snackbar.openSnackBar(
            this.transloco.translate('giveAccess.values.left', {
              name: this.nameText(),
            }),
            'warning'
          ),
      });
  }

  /** Adds to the role of a key that exists; asking twice changes nothing. */
  private giveMore(
    target: Caller,
    choice: AccessChoice,
    wanted: GrantRow[],
    values: Values | null
  ) {
    const { roleId, keyId, name } = target;
    if (roleId === null) return;
    const url = `${URLS.ROLES}/${roleId}`;
    const params = { related: 'role_service_access_by_role_id' };
    const now = this.caller()?.values;
    // Where it can, only the ticked tables change, and before they open.
    const columns = values && now ? this.chosenColumns(now) : [];
    const maskFirst =
      columns.length > 0 || (values === 'masked' && now === 'real');
    this.sending.set(true);
    this.http
      .get<{ roleServiceAccessByRoleId?: RoleRow[] }>(url, {
        params,
        context: silent(),
      })
      .pipe(
        switchMap(role => {
          const rows = rowsToAdd(role.roleServiceAccessByRoleId ?? [], wanted);
          if (!rows) throw new Error('liveData.allow.byHand');
          // Only what is sent changes; the other rows stay.
          const add = !rows.length
            ? of(null)
            : this.http.patch(
                url,
                { role_service_access_by_role_id: rows },
                { params, context: silent() }
              );
          if (!maskFirst) return add;
          return this.setValuesOf(
            keyId,
            columns.length ? undefined : 'masked',
            columns
          ).pipe(
            switchMap(({ previous }) =>
              (add as Observable<unknown>).pipe(
                catchError((error: unknown) => this.unmask(previous, error))
              )
            )
          );
        }),
        switchMap(() =>
          values === 'real' && !columns.length ? this.giveReal(keyId) : of(null)
        ),
        timeout(ANSWER_MS),
        finalize(() => {
          this.sending.set(false);
          this.saving.set(false);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: () => this.finish({ keyId, roleId }, choice, name, target),
        error: error => this.error.set(normalizeError(error)),
      });
  }

  /** The tables were refused, so the key goes back to what it had. Without a
   *  clear answer they may be there, and then the mask stays. */
  private unmask(previous: Previous | null, error: unknown): Observable<never> {
    const { kind } = normalizeError(error);
    const back =
      !previous || kind === 'network' || kind === 'server'
        ? of(null)
        : this.service.takeBack(previous).pipe(
            tap(({ now }) => this.known.set(now)),
            catchError(() => of(null))
          );
    return back.pipe(switchMap(() => throwError(() => error)));
  }

  /** Role, access and key are made together, or none of them is. */
  private create(name: string, rows: unknown[], active: boolean) {
    this.sending.set(true);
    return this.http
      .post<{
        resource: Array<{
          id: number;
          appByRoleId?: Array<{ id: number; createdDate?: string }>;
        }>;
      }>(
        `${URLS.ROLES}?fields=id&related=app_by_role_id`,
        {
          resource: [
            {
              name,
              is_active: true,
              role_service_access_by_role_id: rows,
              app_by_role_id: [
                {
                  name,
                  type: 0,
                  is_active: active,
                  api_key: this.apiKey,
                  ...(this.who() === 'agent' && { description: FOR_AGENT }),
                },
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
          const app = role.appByRoleId?.[0];
          return app
            ? of({
                roleId: role.id,
                keyId: app.id,
                madeAt: parseDfDate(app.createdDate),
              })
            : this.found();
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
        })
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
    return !this.target() && this.limits() && this.period() !== 'none';
  }

  private get limit(): MadeAccess['limit'] {
    const period = this.period();
    return this.limited && period !== 'none'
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
    { keyId, roleId, madeAt }: Made,
    choice: AccessChoice,
    keyName: string,
    target?: Caller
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
      ...(madeAt && { madeAt }),
      keyName,
      apiKey: target?.apiKey ?? this.apiKey,
      level: choice.level,
      hasTables: choice.hasTables,
      tables: choice.tables,
      readOnly: choice.readOnly ?? [],
      ...(target && {
        before: {
          read: [...this.held().read],
          write: [...this.held().write],
        },
      }),
      everyTable: choice.everyTable,
      parts: choice.parts,
      refused: choice.everyTable
        ? []
        : mostSensitiveFirst(
            (this.tables() ?? []).filter(
              ({ name }) =>
                !choice.tables.includes(name) && !this.held().read.has(name)
            )
          ).map(({ name }) => name),
      exposed: [
        ...new Set(
          (this.tables() ?? [])
            .filter(({ name }) => choice.tables.includes(name))
            .flatMap(table =>
              this.realOf(table, keyId).map(name => `${table.name}.${name}`)
            )
        ),
      ],
      ...(this.known()?.canSet && {
        personal: this.personalChosen(),
      }),
      rows: [
        ...(target?.rows ?? []),
        ...grantRows(choice)
          .filter(row => row.service_id === this.data.serviceId)
          .map(row => ({
            service: this.data.serviceName,
            component: row.component,
            verbMask: row.verb_mask,
            requestorMask: row.requestor_mask,
          })),
      ],
      call: exampleCall(choice, this.data.serviceName, example),
      agent: choice.agent,
      server: choice.agent
        ? this.servers().find(({ id }) => id === this.server())
        : undefined,
      limit: this.limit,
    });
    if (!target && this.limits() && this.period() === 'none') {
      this.decided.noteUnlimited({ id: keyId, name: keyName }, true);
    }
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

function withNames(
  set: ReadonlySet<string>,
  names: string[],
  on: boolean
): ReadonlySet<string> {
  const next = new Set(set);
  names.forEach(name => (on ? next.add(name) : next.delete(name)));
  return next;
}

// Whoever only opens it imports the dialog from there, to load this later.
export { DfGiveAccessDialog } from './df-give-access-dialog';
