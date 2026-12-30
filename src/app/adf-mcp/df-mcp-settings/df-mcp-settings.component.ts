/**
 * Settings tab. The shell owns Save: every control mutates the draft through
 * the McpEditorStore and calls touch(), and the save bar picks it up. The one
 * direct write on this tab is the manual cache flush.
 */
import { DF_DIALOG } from 'src/app/shared/constants/dialog';
import {
  MatCheckboxChange,
  MatCheckboxModule,
} from '@angular/material/checkbox';
import { CommonModule } from '@angular/common';
import {
  Component,
  EventEmitter,
  Inject,
  Input,
  OnChanges,
  OnInit,
  Output,
  SimpleChanges,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioChange, MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { forkJoin } from 'rxjs';
import { SemanticCatalogApiService } from 'src/app/adf-semantic-catalog/semantic-catalog-api.service';
import {
  exposesService,
  overviewTotals,
} from 'src/app/adf-semantic-catalog/semantic-catalog';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import {
  CACHE_SERVICE_TOKEN,
  SERVICES_SERVICE_TOKEN,
  SERVICE_TYPE_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import { GenericListResponse } from 'src/app/shared/types/generic-http';
import {
  LazyMode,
  ToolStyle,
  normalizeLazyMode,
  serializeMcpConfig,
} from '../mcp-effective';
import { adminText } from '../mcp-context.service';
import { McpEditorStore } from '../mcp-store';
import { mcpConfirm } from '../df-mcp-confirm-dialog.component';
import {
  DfMcpHousekeepingDialogComponent,
  McpHousekeepingDialogData,
} from './df-mcp-housekeeping-dialog.component';

interface OAuthServiceOption {
  name: string;
  label: string;
}

/** A database's semantic catalog, as the list under the switches shows it. */
interface CatalogRow {
  service: string;
  label: string;
  approved: number;
}

const SECRET_MASK = '••••••••';

function randomHex64(): string {
  const bytes = new Uint8Array(32);
  const c: Crypto | undefined = (globalThis as any).crypto;
  if (c?.getRandomValues) {
    c.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

@UntilDestroy()
@Component({
  selector: 'df-mcp-settings',
  standalone: true,
  templateUrl: './df-mcp-settings.component.html',
  styleUrls: ['./df-mcp-settings.component.scss'],
  imports: [
    CommonModule,
    DfDisclosureComponent,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    MatCheckboxModule,
    RouterLink,
    TranslocoPipe,
  ],
})
export class DfMcpSettingsComponent implements OnInit, OnChanges {
  @Input({ required: true }) store!: McpEditorStore;
  @Output() requestDelete = new EventEmitter<void>();

  /** A new store means a different service: drop the local draft field. */
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['store'] && !changes['store'].firstChange) {
      this.newRedirectUri = '';
      this.redirectError = '';
      this.allCatalogs = false;
    }
  }

  /** As at the top of the page and in the form that makes a server. */
  get adminLine(): string {
    const context = this.store.context();
    return context && !this.store.isSystemMcp
      ? adminText(this.store, context)
      : '';
  }

  /** OAuth-group services on this instance, for the Auto OAuth picker. */
  oauthServices: OAuthServiceOption[] = [];
  oauthLoaded = false;

  /** Every database's catalog; empty when there is none to open. */
  private overview: CatalogRow[] = [];
  readonly catalogLimit = 10;
  allCatalogs = false;

  newRedirectUri = '';
  redirectError = '';
  advancedOpen = false;
  flushingCache = false;

  constructor(
    @Inject(SERVICE_TYPE_SERVICE_TOKEN)
    private serviceTypeService: DfBaseCrudService,
    @Inject(SERVICES_SERVICE_TOKEN) private servicesService: DfBaseCrudService,
    @Inject(CACHE_SERVICE_TOKEN) private cacheService: DfBaseCrudService,
    private snackbarService: DfSnackbarService,
    private dialog: MatDialog,
    private semanticApi: SemanticCatalogApiService
  ) {}

  ngOnInit(): void {
    this.loadOauthServices();
    this.loadCatalogs();
  }

  private loadCatalogs(): void {
    if (this.store.isSystemMcp) return;
    this.semanticApi
      .overview()
      .pipe(untilDestroyed(this))
      .subscribe({
        next: rows => {
          this.overview = rows
            .map(row => ({
              service: row.service,
              label: row.label || row.service,
              approved: overviewTotals(row).approved,
            }))
            // What agents get first, then by name.
            .sort(
              (a, b) =>
                Number(b.approved > 0) - Number(a.approved > 0) ||
                a.label.localeCompare(b.label)
            );
        },
        // Not installed, or not for this user: the switches stand alone.
        error: () => undefined,
      });
  }

  /** Fetch types in group 'OAuth', then the services of those types. */
  private loadOauthServices(): void {
    forkJoin({
      types: this.serviceTypeService.getAll<GenericListResponse<any>>({
        fields: 'name,group',
        limit: 1000,
      }),
      services: this.servicesService.getAll<GenericListResponse<any>>({
        limit: 1000,
        fields: 'id,name,label,type',
        sort: 'name',
      }),
    }).subscribe({
      next: ({ types, services }) => {
        const oauthTypes = new Set(
          (types?.resource ?? [])
            .filter((t: any) => t.group === 'OAuth')
            .map((t: any) => t.name)
        );
        this.oauthServices = (services?.resource ?? [])
          .filter((s: any) => oauthTypes.has(s.type))
          .map((s: any) => ({ name: s.name, label: s.label || s.name }));
        this.oauthLoaded = true;
      },
      error: () => {
        // Picker degrades to None + the stored value; nothing is asserted.
        this.oauthLoaded = true;
      },
    });
  }

  /* ------------------------------ identity ------------------------------ */
  get renamePending(): boolean {
    return this.store.draftName !== this.store.service.name;
  }

  setName(value: string): void {
    this.store.draftName = value;
    this.store.touch();
  }

  setLabel(value: string): void {
    this.store.draftLabel = value;
    this.store.touch();
  }

  setDescription(value: string): void {
    this.store.draftDescription = value;
    this.store.touch();
  }

  /** About the saved server first, then about what a save would change. */
  get activeText(): string {
    const { service, draftIsActive } = this.store;
    if (service.isActive === draftIsActive) {
      return service.isActive ? '' : 'Stopped: clients cannot connect.';
    }
    return service.isActive
      ? 'Still running. It stops when you save.'
      : 'Still stopped. It starts when you save.';
  }

  setActive(event: MatCheckboxChange): void {
    this.store.draftIsActive = event.checked;
    this.store.touch();
  }

  /* --------------------------- authentication --------------------------- */
  addRedirect(): void {
    const value = this.newRedirectUri.trim();
    if (!isAddress(value)) {
      this.redirectError = value
        ? 'This is not an address. It starts with https:// or the name of the program, such as cursor://'
        : 'Enter the callback address that the client shows';
      return;
    }
    if (this.store.cfg.redirectUris.includes(value)) {
      this.redirectError = 'This URI is already in the list';
      return;
    }
    this.store.cfg.redirectUris.push(value);
    this.newRedirectUri = '';
    this.store.touch();
  }

  removeRedirect(index: number): void {
    this.store.cfg.redirectUris.splice(index, 1);
    this.store.touch();
  }

  setLoginUrl(value: string): void {
    this.store.cfg.customLoginUrl = value;
    this.store.touch();
  }

  setAutoOauth(value: string | null): void {
    this.store.cfg.autoOauthService = value;
    this.store.touch();
  }

  /** Stored value that no longer matches an OAuth service — kept visible. */
  get missingAutoOauth(): boolean {
    const v = this.store.cfg.autoOauthService;
    return (
      !!v && this.oauthLoaded && !this.oauthServices.some(s => s.name === v)
    );
  }

  setAllowApiKey(event: MatCheckboxChange): void {
    this.store.cfg.allowApiKeyAuth = event.checked;
    this.store.touch();
  }

  setRequireRoleAccess(event: MatCheckboxChange): void {
    this.store.cfg.requireRoleAccess = event.checked;
    this.store.touch();
  }

  /** The switch allows what the Tools tab turns on, and nothing is on there. */
  get noWriteTool(): boolean {
    return this.store.backendLoaded && this.store.effective().readOnly;
  }

  setAllowWrites(event: MatCheckboxChange): void {
    this.store.cfg.allowWrites = event.checked;
    this.store.touch();
  }

  setSemanticTools(event: MatCheckboxChange): void {
    this.store.cfg.semanticTools = event.checked;
    this.store.touch();
  }

  setSemanticCatalog(event: MatCheckboxChange): void {
    this.store.cfg.semanticCatalog = event.checked;
    this.store.touch();
  }

  /** The catalogs this server covers, following unsaved picks on the Tools tab. */
  get catalogs(): CatalogRow[] {
    const names = this.store.cfg.exposedServices.map(n => n.toLowerCase());
    // An empty list with scoping turned off serves every database.
    const exposes = names.length || this.scopeToolsOn ? names : null;
    return this.overview.filter(c => exposesService({ exposes }, c.service));
  }

  trackByCatalog = (_: number, c: CatalogRow) => c.service;

  setCompactResults(event: MatCheckboxChange): void {
    this.store.cfg.compactResults = event.checked;
    this.store.touch();
  }

  regenerateSecret(): void {
    mcpConfirm(this.dialog, {
      title: 'Replace the client secret?',
      text: 'Clients using the old secret stop connecting once you save.',
      action: 'Replace secret',
    }).subscribe(yes => {
      if (!yes) return;
      this.store.cfg.oauthClientSecret = randomHex64();
      this.store.touch(); // dirty bar picks it up — the shell owns Save
      this.snackbarService.openSnackBar(
        'New client secret made. Save to apply.',
        'success'
      );
    });
  }

  /* ------------------------------- serving ------------------------------ */
  /** Stored null renders as prefixed (server default) — never as "Auto". */
  get toolStyleValue(): ToolStyle {
    return this.store.cfg.toolStyle === 'merged' ? 'merged' : 'prefixed';
  }

  /** A radio change always writes the explicit value, never null. */
  onToolStyleChange(event: MatRadioChange): void {
    const value: ToolStyle = event.value === 'merged' ? 'merged' : 'prefixed';
    this.store.cfg.toolStyle = value;
    this.store.touch();
  }

  get styleChanged(): boolean {
    return this.store.cfg.toolStyle !== this.store.savedCfg.toolStyle;
  }

  /**
   * The stored contract is exactly auto|on|off (PHP picklist + daemon).
   * Display funnels through the model's normalization so legacy stored
   * tokens ('always'/'never'/booleans) render as their on/off equivalent.
   */
  get lazyValue(): LazyMode {
    return normalizeLazyMode(this.store.cfg.lazyMode);
  }

  /** Writes only contract tokens — never 'always'/'never'. */
  setLazy(value: LazyMode): void {
    this.store.cfg.lazyMode = value;
    this.store.touch();
  }

  /** scope_tools rides in the untouched-config spread; absent means on. */
  get scopeToolsOn(): boolean {
    const rest = this.store.cfg.rest ?? {};
    const v = rest['scope_tools'] ?? rest['scopeTools'];
    return v === undefined || v === null ? true : !!v;
  }

  /* ---------------------------- housekeeping ---------------------------- */
  /** Leftover settings are worth a look, so the closed section names them. */
  get advancedSummary(): string | null {
    const n = this.orphanCount;
    return n ? `${n} unused tool ${n === 1 ? 'setting' : 'settings'}` : null;
  }

  get orphanCount(): number {
    // Before the backend catalog loads, orphan detection would be a guess.
    return this.store.backendLoaded ? this.store.orphans().length : 0;
  }

  openHousekeeping(): void {
    const keys = this.store.orphans();
    if (!keys.length) return;
    this.dialog
      .open<
        DfMcpHousekeepingDialogComponent,
        McpHousekeepingDialogData,
        string[]
      >(DfMcpHousekeepingDialogComponent, {
        data: { keys },
        ...DF_DIALOG.small,
      })
      .afterClosed()
      .subscribe(selected => {
        if (!selected || selected.length === 0) return;
        for (const key of selected) this.store.cfg.disabledTools.delete(key);
        this.store.touch();
        this.snackbarService.openSnackBar(
          `Removed ${selected.length} saved tool setting${
            selected.length === 1 ? '' : 's'
          }. Save to apply.`,
          'success'
        );
      });
  }

  /** The ONE permitted direct API call on this tab. */
  flushCache(): void {
    if (this.flushingCache) return;
    this.flushingCache = true;
    this.cacheService.delete(this.store.service.name).subscribe({
      next: () => {
        this.flushingCache = false;
        this.snackbarService.openSnackBar('Cache flushed.', 'success');
      },
      error: () => {
        this.flushingCache = false;
        this.snackbarService.openSnackBar('Cache flush failed.', 'error');
      },
    });
  }

  /* -------------------------- full configuration ------------------------ */
  get fullConfigJson(): string {
    const out = serializeMcpConfig(this.store.cfg, this.store.service.type);
    if (out['oauthClientSecret']) out['oauthClientSecret'] = SECRET_MASK;
    return JSON.stringify(out, null, 2);
  }
}

/** Programs on a computer have schemes of their own. */
function isAddress(value: string): boolean {
  if (!/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(value)) return false;
  try {
    return !!new URL(value);
  } catch {
    return false;
  }
}
