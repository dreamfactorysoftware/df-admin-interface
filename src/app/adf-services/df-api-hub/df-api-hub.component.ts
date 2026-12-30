import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Injector,
  Input,
  OnInit,
  Output,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AsyncPipe, NgFor, NgIf } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import { HttpClient } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  EMPTY,
  Observable,
  Subscription,
  catchError,
  map,
  of,
  takeUntil,
  takeWhile,
  timer,
} from 'rxjs';
import { DfApiHealthService } from 'src/app/adf-home/df-home-health/df-api-health.service';
import { DfApiProblemComponent } from 'src/app/adf-home/df-home-health/df-api-problem.component';
import { SemanticAvailabilityService } from 'src/app/adf-semantic-catalog/semantic-availability.service';
import { costsPerUse } from 'src/app/shared/rules/charged';
import { Caller } from 'src/app/shared/access/access.types';
import { ServerConfig, offeredBy } from 'src/app/shared/access/ai-agents';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import {
  DfPersonalColumnsService,
  maskedOf,
  placesOf,
} from 'src/app/shared/access/df-personal-columns.service';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { DfGiveAccessDialog } from 'src/app/shared/access/df-give-access-dialog';
import { activityParams } from 'src/app/shared/calls/activity-params';
import {
  Counted,
  countBy,
  countOf,
  countText,
} from 'src/app/shared/calls/call-counts';
import type { CallFilter } from 'src/app/shared/calls/calls.types';
import {
  DfCallCountsService,
  daysAgo,
} from 'src/app/shared/calls/df-call-counts.service';
import {
  DfCallsComponent,
  Named,
} from 'src/app/shared/calls/df-calls.component';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { DfLiveDataComponent } from 'src/app/shared/live/df-live-data.component';
import { ListedTable, tablesPath } from 'src/app/shared/live/live-data';
import { DfSystemConfigDataService } from 'src/app/shared/services/df-system-config-data.service';
import { DfCurrentServiceService } from 'src/app/shared/services/df-current-service.service';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { ROUTES } from 'src/app/shared/types/routes';
import { Service } from 'src/app/shared/types/service';
import { parseDfDate } from 'src/app/shared/utilities/access-usage';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { SHARED_READ, silent } from 'src/app/shared/utilities/http-contexts';
import {
  DfServiceProbeService,
  ProbeState,
} from '../df-manage-services/df-service-probe.service';
import { DfServiceHealthPanelComponent } from '../df-service-health-panel/df-service-health-panel.component';
import { AgentServer, DfApiCallersComponent } from './df-api-callers.component';
import { DfApiProtectionComponent } from './df-api-protection.component';
import {
  ChargedRows,
  DfChargedRowsComponent,
  UNKNOWN,
  hasSwitch,
} from './df-charged-rows.component';
import {
  DfHandoverDialogComponent,
  HandoverData,
  PersonalValues,
} from './df-handover-dialog.component';
import { LimitRecord, describeUse } from './hub.logic';
import { DfPaidReadsService } from 'src/app/shared/live/paid-reads.service';

/** How long the page waits for a first call without being asked. */
const WAIT_MS = 10 * 60_000;
const CALL_DAYS = 7;

interface McpRecord extends AgentServer {
  isActive?: boolean;
  config?: ServerConfig;
}

/**
 * The page of one API: its address, real answers, who can call it and what
 * protects it. The connection itself is behind Settings.
 */
@Component({
  selector: 'df-api-hub',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AsyncPipe,
    NgFor,
    NgIf,
    MatButtonModule,
    MatDialogModule,
    RouterLink,
    TranslocoPipe,
    DfApiCallersComponent,
    DfApiProblemComponent,
    DfApiProtectionComponent,
    DfChargedRowsComponent,
    DfCallsComponent,
    DfErrorDetailComponent,
    DfLiveDataComponent,
    DfServiceHealthPanelComponent,
  ],
  templateUrl: './df-api-hub.component.html',
  styleUrls: ['./df-api-hub.component.scss'],
})
export class DfApiHubComponent implements OnInit {
  @Input({ required: true }) service!: Service;
  @Input() typeLabel = '';
  /** Route group ('Database', 'File', ...); selects the connection check. */
  @Input() group: string | null = null;
  /** Has tables, so there are rows to show. */
  @Input() isDatabase = false;
  @Output() openSettings = new EventEmitter<void>();

  private http = inject(HttpClient);
  private personal = inject(DfPersonalColumnsService);
  private callersService = inject(DfCallersService);
  private callCounts = inject(DfCallCountsService);
  private server = inject(DfServerAddressService);
  private accessDialog = inject(DfGiveAccessDialog);
  private dialog = inject(MatDialog);
  private clipboard = inject(Clipboard);
  private probes = inject(DfServiceProbeService);
  private setup = inject(DfSetupService);
  private home = inject(DfApiHealthService);
  private currentService = inject(DfCurrentServiceService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private injector = inject(Injector);

  readonly semanticAvailable$ = inject(SemanticAvailabilityService).available$;
  readonly semanticPath = `/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`;

  /** Null: its rows cost nothing. Undefined until that is known; no row is
   *  read before. */
  readonly charged = signal<ChargedRows | null | undefined>(undefined);
  private config = inject(DfSystemConfigDataService);
  /** Where the server does not say it, the kind of database does. */
  readonly unsaid = (): ChargedRows | null =>
    costsPerUse({ type: this.service.type }) ? UNKNOWN : null;
  private paid = inject(DfPaidReadsService);
  readonly holdsRows = computed(
    () =>
      !!this.charged() &&
      !this.charged()?.showRows &&
      !this.paid.isAgreed(this.service.name)
  );
  /** Nothing is asked of its database yet: not the rows, not the names of its
   *  tables and not whether it answers. */
  readonly quiet = computed(
    () => this.charged() === undefined || this.holdsRows()
  );
  readonly copied = signal(false);
  readonly probe = signal<ProbeState | 'idle'>('idle');
  /** null while they are read. */
  readonly callers = signal<Caller[] | null>(null);
  readonly callersError = signal<AppError | null>(null);
  readonly tables = signal<string[]>([]);
  readonly agents = signal<AgentServer[]>([]);
  /** Live rows are read again when this moves. */
  readonly version = signal(0);
  readonly showAs = signal<number | null>(null);
  /** The live rows open on the comparison of this table. */
  readonly compare = signal<string | null>(null);
  callFilter: CallFilter = {};
  /** The calls of 7 days; null without a log. */
  private counted = signal<Counted | null>(null);
  private counts = computed(() => {
    const counted = this.counted();
    return counted && countBy(counted.rows, 'key');
  });
  /** Calls sent from these pages to try something, which are in no number
   *  above. */
  readonly tests = computed(() => {
    const counted = this.counted();
    if (!counted?.tests) return null;
    const { calls, tests: n } = countOf(counted.rows);
    // Without a call the list itself names them.
    return calls && n
      ? { n, count: countText(n, counted.tests === 'atLeast') }
      : null;
  });
  readonly testsQuery = () =>
    activityParams({ ...this.callFilter, console: true });
  readonly callsNamed: Named[] = ['api'];
  readonly callsVersion = signal(0);
  /** null until the server has said whether it keeps a list of calls. */
  readonly callsListed = signal<boolean | null>(null);
  readonly useContext = computed(() => ({
    down: !this.service.isActive || this.failing(),
    listed: !!this.callsListed(),
    counts: this.counts(),
    atLeast: !!this.counted()?.atLeast,
  }));

  private allLimits = signal<LimitRecord[] | null>(null);
  readonly limits = computed(() =>
    this.setup.state()?.items.find(item => item.id === 'limit')?.locked
      ? null
      : this.allLimits()
  );
  /** Keys that can be handed to a developer. */
  readonly keys = computed(() =>
    (this.callers() ?? []).filter(
      ({ active, roleActive, apiKey }) => active && roleActive && apiKey
    )
  );

  private waiting?: Subscription;
  private unlike = signal(false);
  private asked = false;
  readonly saidByHome = computed(() => !!this.home.of(this.service.id)?.error);
  readonly failing = computed(
    () =>
      this.probe() === 'failed' ||
      // What this page heard itself is newer.
      (this.probe() !== 'ok' && this.saidByHome())
  );
  readonly light = computed(() =>
    !this.service.isActive
      ? { is: 'idle', says: 'inactive' }
      : this.failing()
        ? { is: 'open', says: 'services.health.short.cannotConnect' }
        : this.probe() === 'ok' || this.home.of(this.service.id)?.at
          ? { is: 'ok', says: 'services.health.probe.ok' }
          : { is: 'idle', says: 'active' }
  );
  @ViewChild(DfServiceHealthPanelComponent)
  private connection?: DfServiceHealthPanelComponent;
  @ViewChild('live') private live?: ElementRef<HTMLElement>;
  @ViewChild(DfLiveDataComponent) private rows?: DfLiveDataComponent;

  /** "Check again" brought an answer: the page is what it is without a
   *  problem. */
  private followHome(): void {
    let failed = false;
    effect(
      () => {
        const last = this.home.of(this.service.id);
        if (last?.error) failed = true;
        else if (failed && last?.at) {
          failed = false;
          this.connection?.recheck();
        }
      },
      { allowSignalWrites: true, injector: this.injector }
    );
    // This page called it later than Home and heard something else, so Home
    // learns of it, once its list is there.
    effect(
      () => {
        const api = this.setup
          .state()
          ?.rows.find(({ id }) => id === this.service.id);
        if (!api) return;
        // An API without a check of its own is called as Home does, for
        // everybody who comes here by a link.
        const unknown =
          !this.isDatabase &&
          this.service.isActive &&
          !untracked(() => this.home.of(api.id));
        if (!this.unlike() && (!unknown || this.asked)) return;
        this.asked = true;
        this.unlike.set(false);
        untracked(() => this.home.again(api));
      },
      { allowSignalWrites: true, injector: this.injector }
    );
  }

  probed(state: ProbeState | 'idle'): void {
    this.probe.set(state);
    this.unlike.set(
      ['failed', 'ok'].includes(state) &&
        (state === 'failed') !== this.saidByHome()
    );
  }

  /** An older API can have had the same name. */
  private callsSince(): Date {
    const since = daysAgo(CALL_DAYS);
    const madeAt = parseDfDate(this.service.createdDate);
    return madeAt && madeAt > since ? madeAt : since;
  }

  ngOnInit(): void {
    if (!hasSwitch(this.config)) this.charged.set(this.unsaid());
    this.followHome();
    // The calls that are counted; what this page reads itself is no call.
    this.callFilter = {
      service: this.service.name,
      since: this.callsSince(),
      console: false,
    };
    this.askWhenFree();
    this.followLinks();
    this.readCallers();
    this.list<LimitRecord>(URLS.LIMITS).subscribe(limits =>
      this.allLimits.set(limits)
    );
    this.list<McpRecord>(`${URLS.SYSTEM_SERVICE}?filter=type=mcp`).subscribe(
      servers =>
        this.agents.set(
          (servers ?? []).filter(({ isActive, config }) => {
            const names = offeredBy(config);
            return (
              isActive !== false &&
              (!names || names.includes(this.service.name))
            );
          })
        )
    );
  }

  /** What the database itself is asked, once that costs nothing or somebody
   *  has said yes to it. */
  private askWhenFree(): void {
    const asking = effect(
      () => {
        if (this.quiet()) return;
        untracked(() => this.askDatabase());
        asking.destroy();
      },
      {
        allowSignalWrites: true,
        injector: this.injector,
        manualCleanup: true,
      }
    );
    this.destroyRef.onDestroy(() => asking.destroy());
    // Not one round later where there is nothing to wait for.
    if (!this.quiet()) {
      asking.destroy();
      this.askDatabase();
    }
  }

  readRows(): void {
    this.paid
      .ask([this.service.name])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  private askDatabase(): void {
    // Whoever switched its rows on has said that the cost is known.
    if (this.charged()) this.paid.agree(this.service.name);
    // Its light is about now, not about the last visit.
    this.probes.refresh(this.service.name);
    if (this.isDatabase && this.service.isActive) {
      this.list<ListedTable>(
        `${BASE_URL}/${tablesPath(this.service.name)}`,
        silent().set(SHARED_READ, true)
      ).subscribe(tables =>
        this.tables.set(
          (tables ?? []).flatMap(t =>
            typeof t === 'string' ? t : (t.name ?? [])
          )
        )
      );
    }
  }

  /** Other pages link here with `?access=1` or `?compare=members`; Back must
   *  not do the same again. */
  private followLinks(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(query => {
        const who = query.get('access');
        const table = query.get('compare');
        if (!who && table === null) return;
        this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { access: null, compare: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
        if (table !== null) this.showComparison(table);
        if (who) this.giveAccess(who === 'agent' ? 'agent' : undefined);
      });
  }

  private showComparison(table: string): void {
    // Asked for again after another tab was opened there: it has to change.
    this.compare.set(null);
    setTimeout(() => {
      this.compare.set(table);
      this.goToRows();
    });
  }

  get baseUrl(): string {
    return `${this.server.origin()}${BASE_URL}/${this.service.name}`;
  }

  get label(): string {
    return this.service.label || this.service.name;
  }

  private countCalls(): void {
    this.callCounts
      .read(
        { service: this.service.name, since: this.callsSince() },
        { tests: true }
      )
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(counted => this.counted.set(counted));
  }

  readCallers(fresh = false): void {
    this.countCalls();
    this.callersService
      .forService(this.service.name, fresh)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: callers => {
          this.callersError.set(null);
          this.callers.set(callers);
          this.awaitFirstCall();
        },
        error: error => this.callersError.set(normalizeError(error)),
      });
  }

  giveAccess(who?: 'app' | 'agent', table = this.rows?.shownTable): void {
    const { id, name, type } = this.service;
    this.accessDialog
      .open({
        serviceId: id,
        serviceName: name,
        serviceLabel: this.label,
        serviceType: type,
        ...(who && { who }),
        ...(table && { table }),
      })
      // A link in the dialog may have led to another page.
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(made => {
        if (!made) return;
        this.readCallers(true);
        // The dialog may have set a limit for the new role.
        this.list<LimitRecord>(URLS.LIMITS).subscribe(limits =>
          this.allLimits.set(limits)
        );
        this.version.update(version => version + 1);
        // What the new key gets; a call from here is not its first one.
        if (this.isDatabase) this.showRowsAs(made.keyId);
        this.callsVersion.update(version => version + 1);
      });
  }

  /** A key was stopped or started: every part of the page depends on it. */
  callersChanged(): void {
    this.accessChanged();
    this.callsVersion.update(version => version + 1);
  }

  /** Something was allowed in the list of calls, which knows already. */
  accessChanged(): void {
    this.readCallers(true);
    this.version.update(version => version + 1);
  }

  showRowsAs(keyId: number): void {
    // Chosen again after another tab was opened there: it has to change.
    this.showAs.set(null);
    setTimeout(() => {
      this.showAs.set(keyId);
      this.goToRows();
    });
  }

  /** Stays where it is while the rows are in the upper half of the screen. */
  private goToRows(): void {
    const box = this.live?.nativeElement;
    const top = box?.getBoundingClientRect().top ?? 0;
    if (top < 0 || top > window.innerHeight / 2) {
      box?.scrollIntoView?.({ block: 'start' });
    }
  }

  copyUrl(): void {
    if (!this.clipboard.copy(this.baseUrl)) return;
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }

  copyForDeveloper(): void {
    this.dialog.open<DfHandoverDialogComponent, HandoverData>(
      DfHandoverDialogComponent,
      {
        ...DF_DIALOG.middle,
        data: {
          serviceName: this.service.name,
          serviceLabel: this.label,
          tables: this.tables(),
          callers: this.keys(),
          isDatabase: this.isDatabase,
          valuesFor: (caller, fresh) => this.valuesFor(caller, fresh),
        },
      }
    );
  }

  /** What this key gets masked and what not. */
  private valuesFor(caller: Caller, fresh = false): Observable<PersonalValues> {
    if (!this.isDatabase) return of({ masked: [], real: [] });
    return this.personal.given({ key: caller.keyId }, caller.rows, fresh).pipe(
      map(given => {
        const own = given.get(this.service.name);
        return { masked: maskedOf(own?.masked), real: placesOf(own?.real) };
      })
    );
  }

  /** The API docs page opens on this service. */
  rememberForDocs(): void {
    this.currentService.setCurrentServiceId(this.service.id);
  }

  /** The light of a new key turns green while the page is open. */
  private awaitFirstCall(): void {
    this.waiting?.unsubscribe();
    const { name } = this.service;
    const isNew = (caller: Caller) =>
      describeUse(caller, name).light === 'warn';
    // The newest one is the one somebody is trying out.
    const next = (this.callers() ?? [])
      .filter(isNew)
      .sort((a, b) => b.keyId - a.keyId)[0];
    if (!next) return;
    this.waiting = this.callersService
      .watch(next.keyId)
      .pipe(
        takeWhile(isNew, true),
        takeUntil(timer(WAIT_MS)),
        catchError(() => EMPTY),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(now => {
        if (!isNew(now)) {
          this.countCalls();
          this.callsVersion.update(version => version + 1);
        }
        this.callers.update(
          callers =>
            callers?.map(caller =>
              caller.keyId === now.keyId ? now : caller
            ) ?? null
        );
      });
  }

  /** null when it cannot be read: this instance or license lacks it. */
  private list<T>(url: string, context = silent()): Observable<T[] | null> {
    return this.http.get<{ resource?: T[] }>(url, { context }).pipe(
      map(res => res?.resource ?? []),
      catchError(() => of(null)),
      takeUntilDestroyed(this.destroyRef)
    );
  }
}
