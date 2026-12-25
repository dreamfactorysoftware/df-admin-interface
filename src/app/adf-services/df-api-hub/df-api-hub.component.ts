import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AsyncPipe, NgFor, NgIf } from '@angular/common';
import { Clipboard } from '@angular/cdk/clipboard';
import { HttpClient } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@ngneat/transloco';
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
import { SemanticAvailabilityService } from 'src/app/adf-semantic-catalog/semantic-availability.service';
import { Caller } from 'src/app/shared/access/access.types';
import { DfCallersService } from 'src/app/shared/access/df-callers.service';
import { DfGiveAccessDialog } from 'src/app/shared/access/df-give-access.component';
import { handoverText } from 'src/app/shared/components/df-artifact-card/handover';
import { DfErrorDetailComponent } from 'src/app/shared/components/df-error-detail/df-error-detail.component';
import { BASE_URL, URLS } from 'src/app/shared/constants/urls';
import { DfLiveDataComponent } from 'src/app/shared/live/df-live-data.component';
import { DfCurrentServiceService } from 'src/app/shared/services/df-current-service.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { DfSetupService } from 'src/app/shared/setup/df-setup.service';
import { ROUTES } from 'src/app/shared/types/routes';
import { Service } from 'src/app/shared/types/service';
import { AppError, normalizeError } from 'src/app/shared/utilities/app-error';
import { silent } from 'src/app/shared/utilities/http-contexts';
import { ProbeState } from '../df-manage-services/df-service-probe.service';
import { DfServiceHealthPanelComponent } from '../df-service-health-panel/df-service-health-panel.component';
import { AgentServer, DfApiCallersComponent } from './df-api-callers.component';
import { DfApiProtectionComponent } from './df-api-protection.component';
import {
  DfSampleCallDialogComponent,
  SampleCallData,
} from './df-sample-call-dialog.component';
import { LimitRecord, describeUse } from './hub.logic';

/** How long the page waits for a first call without being asked. */
const WAIT_MS = 10 * 60_000;
/** Keys offered by name in "Copy for developer". */
const MAX_KEYS = 10;

interface McpRecord extends AgentServer {
  isActive?: boolean;
  config?: { exposedServices?: string[] | null };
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
    MatIconModule,
    MatMenuModule,
    RouterLink,
    TranslocoPipe,
    DfApiCallersComponent,
    DfApiProtectionComponent,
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
  private callersService = inject(DfCallersService);
  private accessDialog = inject(DfGiveAccessDialog);
  private dialog = inject(MatDialog);
  private clipboard = inject(Clipboard);
  private snackbar = inject(DfSnackbarService);
  private transloco = inject(TranslocoService);
  private setup = inject(DfSetupService);
  private currentService = inject(DfCurrentServiceService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);

  readonly semanticAvailable$ = inject(SemanticAvailabilityService).available$;
  readonly semanticPath = `/${ROUTES.AI}/${ROUTES.AI_SEMANTIC_CATALOG}`;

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

  private allLimits = signal<LimitRecord[] | null>(null);
  readonly limits = computed(() =>
    this.setup.state()?.items.find(item => item.id === 'limit')?.locked
      ? null
      : this.allLimits()
  );
  /** Keys that can be handed to a developer. */
  readonly keys = computed(() =>
    (this.callers() ?? [])
      .filter(
        ({ active, roleActive, apiKey }) => active && roleActive && apiKey
      )
      .slice(0, MAX_KEYS)
  );

  private waiting?: Subscription;
  @ViewChild('live') private live?: ElementRef<HTMLElement>;
  @ViewChild(DfLiveDataComponent) private rows?: DfLiveDataComponent;

  ngOnInit(): void {
    this.followAccess();
    this.readCallers();
    this.list<LimitRecord>(URLS.LIMITS).subscribe(limits =>
      this.allLimits.set(limits)
    );
    this.list<McpRecord>(`${URLS.SYSTEM_SERVICE}?filter=type=mcp`).subscribe(
      servers =>
        this.agents.set(
          (servers ?? []).filter(({ isActive, config }) => {
            // Without a list of its own a server offers every API.
            const names = config?.exposedServices;
            return (
              isActive !== false &&
              (!names?.length || names.includes(this.service.name))
            );
          })
        )
    );
    if (this.isDatabase && this.service.isActive) {
      this.list<string>(
        `${BASE_URL}/${encodeURIComponent(this.service.name)}/_table?as_list=true`
      ).subscribe(tables => this.tables.set(tables ?? []));
    }
  }

  /** Home links here with `?access=1`; Back must not open the dialog again. */
  private followAccess(): void {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(query => {
        const who = query.get('access');
        if (!who) return;
        this.router.navigate([], {
          relativeTo: this.route,
          queryParams: { access: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
        this.giveAccess(who === 'agent' ? 'agent' : undefined);
      });
  }

  get baseUrl(): string {
    return `${window.location.origin}${BASE_URL}/${this.service.name}`;
  }

  get label(): string {
    return this.service.label || this.service.name;
  }

  trackKey = (_: number, caller: Caller) => caller.keyId;

  readCallers(fresh = false): void {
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

  giveAccess(who?: 'app' | 'agent', table = this.rows?.picked): void {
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
      .subscribe(made => {
        if (!made) return;
        this.readCallers(true);
        // The dialog may have set a limit for the new role.
        this.list<LimitRecord>(URLS.LIMITS).subscribe(limits =>
          this.allLimits.set(limits)
        );
        // Not shown as the new key: that call would count as its first.
        this.version.update(version => version + 1);
      });
  }

  /** A key was stopped or started: every part of the page depends on it. */
  callersChanged(): void {
    this.readCallers(true);
    this.version.update(version => version + 1);
  }

  showRowsAs(keyId: number): void {
    // Chosen again after another tab was opened there: it has to change.
    this.showAs.set(null);
    setTimeout(() => {
      this.showAs.set(keyId);
      this.live?.nativeElement.scrollIntoView?.({ block: 'start' });
    });
  }

  copyUrl(): void {
    if (!this.clipboard.copy(this.baseUrl)) return;
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 2000);
  }

  copyForDeveloper(caller?: Caller): void {
    const text = handoverText(
      {
        serviceName: this.service.name,
        serviceLabel: this.label,
        tables: this.tables(),
        caller,
      },
      this.transloco
    );
    const copied = this.clipboard.copy(text);
    this.snackbar.openSnackBar(
      this.transloco.translate(
        copied
          ? caller
            ? 'services.hub.copy.done'
            : 'services.hub.copy.doneNoKey'
          : 'services.hub.copy.failed',
        { name: caller?.name }
      ),
      copied ? 'success' : 'error'
    );
  }

  openCode(): void {
    this.dialog.open<DfSampleCallDialogComponent, SampleCallData>(
      DfSampleCallDialogComponent,
      {
        width: '720px',
        maxWidth: '92vw',
        data: {
          name: this.service.name,
          label: this.label,
          baseUrl: this.baseUrl,
          tables: this.tables(),
          callers: this.keys(),
        },
      }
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
      .subscribe(now =>
        this.callers.update(
          callers =>
            callers?.map(caller =>
              caller.keyId === now.keyId ? now : caller
            ) ?? null
        )
      );
  }

  /** null when it cannot be read: this instance or license lacks it. */
  private list<T>(url: string): Observable<T[] | null> {
    return this.http.get<{ resource?: T[] }>(url, { context: silent() }).pipe(
      map(res => res?.resource ?? []),
      catchError(() => of(null)),
      takeUntilDestroyed(this.destroyRef)
    );
  }
}
