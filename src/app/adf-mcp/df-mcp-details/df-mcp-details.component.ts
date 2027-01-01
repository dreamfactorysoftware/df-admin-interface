/**
 * Shell for the MCP service page: state line, Connect / Tools / Settings
 * tabs, save bar with the tool-count delta, and the save pipeline (cache
 * flush, stay in place, reconnect banner). Tabs receive the McpEditorStore and mutate it.
 */
import { DfCopyComponent } from 'src/app/shared/components/df-copy/df-copy.component';
import { CommonModule } from '@angular/common';
import {
  Component,
  Inject,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatTabsModule } from '@angular/material/tabs';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { ActivatedRoute, Router } from '@angular/router';
import {
  Observable,
  Subscription,
  filter,
  forkJoin,
  of,
  switchMap,
  tap,
} from 'rxjs';
import { UntilDestroy } from '@ngneat/until-destroy';
import {
  CACHE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
  SERVICE_TYPE_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfLastStopService } from 'src/app/shared/calls/df-last-stop.service';
import { DfStateService } from 'src/app/shared/state/df-state.service';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { DfServiceHealthService } from '../../adf-services/df-manage-services/df-service-health.service';
import { DfDeleteApiService } from 'src/app/adf-services/delete-question/df-delete-api-dialog.component';
import { mcpAsk, mcpConfirm } from '../df-mcp-confirm-dialog.component';
import { DfMcpActivityComponent } from '../df-mcp-activity/df-mcp-activity.component';
import { McpAddress, addressFor, withEntered } from '../mcp-address';
import { McpServerSwitchService } from '../mcp-server-switch.service';
import {
  healthLevel,
  serializeMcpConfig,
  toBackendServices,
} from '../mcp-effective';
import { McpEditorStore, McpServiceType } from '../mcp-store';
import { McpServerApiService } from '../mcp-server-api.service';
import { DfMcpFrontComponent } from '../df-mcp-front/df-mcp-front.component';
import { ADMIN_IDENTITY, McpContextService } from '../mcp-context.service';
import { DfMcpConnectComponent } from '../df-mcp-connect/df-mcp-connect.component';
import { DfMcpToolsComponent } from '../df-mcp-tools/df-mcp-tools.component';
import { DfMcpInstructionsComponent } from '../df-mcp-instructions/df-mcp-instructions.component';
import { DfMcpSettingsComponent } from '../df-mcp-settings/df-mcp-settings.component';

const TABS = [
  'connect',
  'tools',
  'instructions',
  'activity',
  'settings',
] as const;
export type McpTab = (typeof TABS)[number];

@UntilDestroy({ checkProperties: true })
@Component({
  selector: 'df-mcp-details',
  templateUrl: './df-mcp-details.component.html',
  styleUrls: ['./df-mcp-details.component.scss'],
  standalone: true,
  imports: [
    DfCopyComponent,
    CommonModule,
    MatButtonModule,
    MatTabsModule,
    DfAlertComponent,
    DfMcpFrontComponent,
    DfMcpConnectComponent,
    DfMcpToolsComponent,
    DfMcpInstructionsComponent,
    DfMcpActivityComponent,
    DfMcpSettingsComponent,
    MatDialogModule,
  ],
})
export class DfMcpDetailsComponent implements OnInit, OnDestroy {
  store = new McpEditorStore();
  tab: McpTab = 'connect';
  loading = true;
  saving = false;
  private readonly shared = inject(DfServerAddressService);
  private readonly state = inject(DfStateService);
  private readonly lastStop = inject(DfLastStopService);
  private readonly contexts = inject(McpContextService);
  private readonly found = signal<McpAddress | null>(null);
  /** Which address the snippets use; null until the server has said. */
  readonly address = computed(() =>
    withEntered(this.found(), this.shared.address())
  );
  /** ?service= names an API this server does not offer. */
  wantedApi: { id: number | null; name: string; label: string } | null = null;
  private wanted = '';
  private sub?: Subscription;
  private routeSub?: Subscription;
  private tabSub?: Subscription;

  constructor(
    private activatedRoute: ActivatedRoute,
    private router: Router,
    @Inject(SERVICES_SERVICE_TOKEN) private servicesService: DfBaseCrudService,
    @Inject(SERVICE_TYPE_SERVICE_TOKEN)
    private serviceTypeService: DfBaseCrudService,
    @Inject(CACHE_SERVICE_TOKEN) private cacheService: DfBaseCrudService,
    private snackbarService: DfSnackbarService,
    private mcpApi: McpServerApiService,
    private dialog: MatDialog,
    private serverSwitch: McpServerSwitchService,
    private listHealth: DfServiceHealthService,
    private deletion: DfDeleteApiService
  ) {}

  ngOnInit(): void {
    this.shared.load().subscribe();
    // Same-route navigations (/ai/mcp/9 -> /ai/mcp/21) reuse this component
    // instance; the resolver re-emits, and the whole editor re-initializes
    // from the newly resolved service instead of showing the old one.
    this.routeSub = this.activatedRoute.data.subscribe(() =>
      this.initFromRoute()
    );
    this.tabSub = this.activatedRoute.queryParamMap.subscribe(params =>
      this.showTab(params.get('tab'))
    );
  }

  private initFromRoute(): void {
    const data = this.activatedRoute.snapshot.data['data'];
    const qp = this.activatedRoute.snapshot.queryParamMap;
    const type: McpServiceType =
      data?.type === 'system_mcp' ? 'system_mcp' : 'mcp';
    // A fresh store per service: the tabs receive a new @Input reference
    // and drop their own per-service UI state via ngOnChanges.
    this.sub?.unsubscribe();
    this.store = new McpEditorStore();
    this.sub = this.store.changes.subscribe(() => undefined);
    this.followState(this.store, data?.id);
    this.store.init(
      {
        id: data?.id,
        name: data?.name ?? '',
        label: data?.label || data?.name || '',
        description: data?.description ?? '',
        isActive: data?.isActive ?? true,
        type,
        raw: data,
      },
      data?.config ?? {}
    );
    this.store.created = qp.get('created') === '1';
    this.saving = false;
    this.found.set(null);
    this.wantedApi = null;
    this.wanted = type === 'mcp' ? (qp.get('service') ?? '') : '';
    // The list keeps who has access; a new server or role is not in there yet.
    this.listHealth.reset();
    // The shell H1 falls back to the raw :id URL segment on detail pages;
    // publish the human label keyed to this URL, like the legacy editor.
    this.showTab(qp.get('tab'));
    this.loading = true;
    this.loadBackendServices();
    const store = this.store;
    store.reloadServerCatalog = () => this.loadServerCatalog(store);
    this.loadServerCatalog(store);
    if (!store.instructions) this.askForInstructions(store);
    this.mcpApi.health().subscribe(h => {
      if (this.store !== store) return;
      store.health = h;
      store.healthChecked = true;
      store.touch();
      void addressFor(h, window.location.origin).then(address => {
        if (this.store === store) this.found.set(address);
      });
    });
  }

  /** A server saved without any settings does not say what can be set. */
  private askForInstructions(store: McpEditorStore): void {
    this.mcpApi
      .knows(store.service.type, 'standard_instructions')
      .subscribe(knows => {
        if (!knows || this.store !== store) return;
        store.offerInstructions();
        this.showTab(this.activatedRoute.snapshot.queryParamMap.get('tab'));
      });
  }

  /** The saved server's real catalog numbers, for the current preview identity. */
  private loadServerCatalog(store: McpEditorStore): void {
    const identity = store.previewIdentity;
    this.mcpApi.catalog(store.service.name, identity).subscribe(c => {
      // Drop late answers for another service or another identity.
      if (this.store !== store || store.previewIdentity !== identity) return;
      store.setServerCatalog(c);
    });
  }

  ngOnDestroy(): void {
    // Whatever was granted or renamed here has to show in the list.
    this.listHealth.reset();
    this.sub?.unsubscribe();
    this.routeSub?.unsubscribe();
    this.tabSub?.unsubscribe();
  }

  private loadBackendServices(): void {
    // The daemon serves tools for Database-group services and local file
    // storage. Fetch types (for the group map) + services in one go.
    forkJoin({
      types: this.serviceTypeService.getAll<GenericListResponse<any>>({
        fields: 'name,group',
        limit: 1000,
      }),
      services: this.servicesService.getAll<GenericListResponse<any>>({
        limit: 1000,
        fields: 'id,name,label,type,is_active',
        sort: 'name',
      }),
    }).subscribe({
      next: ({ types, services }) => {
        const groupMap: Record<string, string> = {};
        for (const t of types?.resource ?? []) groupMap[t.name] = t.group;
        this.store.backendServices = toBackendServices(
          services?.resource ?? [],
          groupMap
        );
        this.store.backendLoaded = true;
        this.loading = false;
        this.checkWanted();
        this.store.touch();
        this.readWho(this.store);
      },
      error: () => {
        this.store.backendLoaded = true;
        this.loading = false;
        this.store.touch();
      },
    });
  }

  /** The headline is about somebody on every tab. */
  private readWho(store: McpEditorStore): void {
    if (store.isSystemMcp) return;
    this.contexts.load(store).subscribe(context => {
      if (this.store !== store) return;
      store.context.set(context);
      if (!store.who()) {
        store.who.set(context.identities[0] ?? ADMIN_IDENTITY);
      }
    });
  }

  /* ------------------------------ header ------------------------------ */
  /** The address that answers: see mcp-address.ts. */
  /** Connect waits for the first call from here on. */
  urlCopied(): void {
    this.store.copied = true;
    this.store.copiedFor = null;
  }

  get mcpUrl(): string {
    const origin = this.address()?.origin ?? this.shared.origin();
    return `${origin}/mcp/${this.store.service.name}`;
  }

  private checkWanted(): void {
    const { wanted, store } = this;
    if (!wanted || store.cfg.exposedServices.includes(wanted)) return;
    const svc = store.backendServices.find(s => s.name === wanted);
    this.wantedApi = {
      id: svc?.id ?? null,
      name: wanted,
      label: svc?.label || wanted,
    };
  }

  offerApi(name: string): void {
    this.store.exposeServices([name], 'ro');
    this.wantedApi = null;
    this.setTab('tools');
  }

  /** "Stopped today 14:56 by you", where the server keeps changes. */
  readonly stopped = signal('');

  /** It can be stopped from a call or a dialog on top of this page as well. */
  private followState(store: McpEditorStore, id: number): void {
    this.stopped.set('');
    this.sub?.add(
      this.state
        .serverOn(id)
        .pipe(
          filter((on): on is boolean => on !== null),
          tap(on => {
            if (on !== store.service.isActive) this.show(store, on);
          }),
          switchMap(on =>
            on ? of('') : this.lastStop.words({ kind: 'server', recordId: id })
          )
        )
        .subscribe(words => this.stopped.set(words))
    );
  }

  private show(s: McpEditorStore, on: boolean): void {
    s.service.isActive = on;
    s.draftIsActive = on;
    if (s.service.raw) s.service.raw.isActive = on;
    if (on) this.loadServerCatalog(s);
    s.touch();
  }

  /** At once, and whatever is still being edited stays as it is. */
  switchServer(): void {
    const s = this.store;
    this.serverSwitch
      .set(s.service, !s.service.isActive)
      .subscribe(on => this.show(s, on));
  }

  /** First failing check other than APP_URL (daemon down, key unreadable...). */
  get otherHealthIssue(): { level: 'error' | 'warning'; text: string } | null {
    const c = this.store.health?.checks?.find(
      x => x.id !== 'app_url' && (x.status || '').toLowerCase() !== 'ok'
    );
    if (!c) return null;
    return {
      level: (c.status || '').toLowerCase() === 'error' ? 'error' : 'warning',
      text: c.message ?? '',
    };
  }

  /** Only what the alerts below the header do not already say. */
  get healthNote(): string {
    const h = this.store.health;
    if (!h) return this.store.healthChecked ? 'Health unavailable' : '';
    if (healthLevel(h) === 'ok' || this.otherHealthIssue) return '';
    // Connect says it, with what to do about it.
    if (h.checks?.every(c => c.id === 'app_url' || c.status === 'ok')) {
      return '';
    }
    return 'MCP health check failed';
  }

  /** In the address, so that a reload, a shared link and Back open it again. */
  setTab(tab: McpTab): void {
    if (tab === this.tab) return;
    void this.router.navigate([], {
      relativeTo: this.activatedRoute,
      queryParams: { tab },
      queryParamsHandling: 'merge',
    });
  }

  private showTab(wanted: string | null): void {
    const tab = TABS.find(tab => tab === wanted) ?? 'connect';
    this.tab =
      tab === 'instructions' && !this.store.instructions ? 'connect' : tab;
    // The title goes by the address, which has just changed.
    const { label, name } = this.store.service;
    this.snackbarService.setPageLabel(this.router.url, label || name);
  }

  private deleted = false;

  /** Reached through the route shim. */
  hasUnsavedChanges(): boolean {
    return !this.deleted && !!this.store?.service && this.store.dirty();
  }

  /* ------------------------------- save ------------------------------- */
  save(): void {
    if (this.saving || !this.store.dirty()) return;
    const s = this.store;
    this.mayRename(s).subscribe(ok => {
      if (ok) this.write(s);
    });
  }

  private mayRename(s: McpEditorStore): Observable<boolean> {
    if (s.draftName === s.service.name) return of(true);
    return mcpConfirm(this.dialog, {
      title: `Rename the server to ${s.draftName}?`,
      text: `Its endpoint becomes …/mcp/${s.draftName}. Connected clients stop working until they use it.`,
      action: 'Rename and save',
    });
  }

  private write(s: McpEditorStore): void {
    const wasTools = s.savedTotalTools();
    const now = s.totalTools();
    const connectionAffecting = s.connectionAffecting();
    const instructionsChanged = s.instructionsChanged();
    const { instructions } = s;
    this.saving = true;
    const payload: any = {
      ...s.service.raw,
      id: s.service.id,
      name: s.draftName,
      label: s.draftLabel,
      description: s.draftDescription,
      isActive: s.draftIsActive,
      type: s.service.type,
      config: serializeMcpConfig(s.cfg, s.service.type),
    };
    delete payload.serviceDocByServiceId;
    this.servicesService.update(s.service.id, payload).subscribe({
      next: () => {
        this.saving = false;
        s.markSaved(instructions);
        // MCP saves always flush the service cache — no button for it.
        this.cacheService.delete(s.service.name).subscribe({
          next: () => undefined,
          error: () => undefined,
        });
        // The saved config is what the server now serves: re-read it.
        this.loadServerCatalog(s);
        if (now === 0) {
          this.snackbarService.openSnackBar(
            'Saved. This server serves no tools: agents can connect but call nothing.',
            'warning'
          );
        } else if (now !== wasTools) {
          this.snackbarService.openSnackBar(
            `Saved — ${now} tools live (was ${wasTools}).`,
            'success'
          );
        } else {
          this.snackbarService.openSnackBar(
            instructionsChanged
              ? 'Saved. Clients are told when they connect again.'
              : 'Saved.',
            'success'
          );
        }
        if (connectionAffecting) {
          s.reconnectBanner = true;
        }
        s.touch();
      },
      error: err => {
        this.saving = false;
        this.snackbarService.openSnackBar(
          err?.error?.error?.message ?? 'Save failed.',
          'error'
        );
      },
    });
  }

  discard(): void {
    this.store.discard();
  }

  /** Delete server (Settings danger zone calls this). */
  deleteServer(): void {
    const { service } = this.store;
    mcpAsk(this.dialog, {
      title: `Delete ${service.label || service.name}?`,
      text: 'Clients lose access at once. This cannot be undone.',
      action: 'Delete server',
      destructive: true,
      typeName: service.name,
      ending: { id: service.id, name: service.name, server: true, gone: true },
    }).subscribe(keys => {
      this.servicesService.delete(service.id).subscribe({
        next: () => {
          this.deleted = true;
          this.listHealth.reset();
          this.snackbarService.openSnackBar('Server deleted.', 'success');
          this.deletion.stopKeys(keys).subscribe();
          // No way back to a page whose server is gone.
          this.router.navigate(['../'], {
            relativeTo: this.activatedRoute,
            replaceUrl: true,
          });
        },
        error: err =>
          this.snackbarService.openSnackBar(
            `${service.label || service.name} was not deleted: ${normalizeError(err).message}`,
            'error'
          ),
      });
    });
  }
}
