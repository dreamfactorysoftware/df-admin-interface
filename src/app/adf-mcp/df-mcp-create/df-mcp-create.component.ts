/**
 * Create page for MCP servers: name, which APIs, who may connect. The rest is
 * under Advanced. `?service=<name>` preselects that API. The consequence line
 * is computed with the same math as the editor. The first save opens the new
 * server's Connect tab with ?created=1.
 */
import { CommonModule } from '@angular/common';
import { Component, Inject, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import { catchError, forkJoin, of } from 'rxjs';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import {
  SERVICES_SERVICE_TOKEN,
  SERVICE_TYPE_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import {
  GenericCreateResponse,
  GenericListResponse,
} from 'src/app/shared/types/generic-http';
import { ROUTES } from 'src/app/shared/types/routes';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { SYSTEM_MCP_TOOLS } from '../../adf-services/df-service-details/system-mcp-tools';
import { serverGrantRows, specsFor } from '../mcp-access';
import { DfMcpAccessApiService, McpRole } from '../mcp-access-api.service';
import {
  EffectiveBreakdown,
  McpBackendService,
  McpConfig,
  ToolStyle,
  effectiveTools,
  parseMcpConfig,
  readOnlyKeys,
  toBackendServices,
} from '../mcp-effective';

export type McpCreateType = 'mcp' | 'system_mcp';
export type McpCreateAccess = 'ro' | 'rw';

/** An existing mcp-type service offered as a clone source. */
export interface McpCloneCandidate {
  id: number;
  name: string;
  label: string;
}

interface ApiGroup {
  title: string;
  testid: string | null;
  all: McpBackendService[];
  shown: McpBackendService[];
}

/** A search box only helps once the list no longer fits at a glance. */
const SEARCH_FROM = 8;

@Component({
  selector: 'df-mcp-create',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    DfAlertComponent,
    DfDisclosureComponent,
    TranslocoPipe,
  ],
  templateUrl: './df-mcp-create.component.html',
  styleUrls: ['./df-mcp-create.component.scss'],
})
export class DfMcpCreateComponent implements OnInit {
  /** Set right before the post-create navigation so the guard lets it pass. */
  private createdOk = false;

  /** What ?service= filled in: leaving without a change of one's own is free. */
  private prefilled = JSON.stringify(['']);

  private entries(): string {
    return JSON.stringify([this.name, ...this.selected]);
  }

  /** Reached through the route shim. */
  hasUnsavedChanges(): boolean {
    return !this.createdOk && this.entries() !== this.prefilled;
  }

  /* ------------------------------ identity ------------------------------ */
  serverType: McpCreateType = 'mcp';
  name = '';
  label = '';
  labelTouched = false;
  nameBlurred = false;
  saveError = '';
  description = '';
  readonly nameErrors: ErrorStateMatcher = {
    isErrorState: () => this.nameTaken() || (this.nameBlurred && !this.name),
  };

  /* ------------------------------ exposure ------------------------------ */
  access: McpCreateAccess = 'ro';
  selected = new Set<string>();
  q = '';
  groups: ApiGroup[] = [];
  /** Selected by a clone, but not an API of this instance. */
  missing: string[] = [];
  /** ?service= named an API this server type cannot serve. */
  unsupported = '';

  /* ------------------------------ callers ------------------------------ */
  /** 'roles' keeps the server closed to everyone but admins and the picked roles. */
  who: 'roles' | 'everyone' = 'roles';
  roles: McpRole[] = [];
  pickedRoles = new Set<number>();
  /** Role id -> which of the selected APIs the role cannot use yet. */
  roleGaps: Record<number, string> = {};

  /** Clone state: curation copied from a sibling — never credentials. */
  cloneApplied = false;
  cloneSource = '';
  cloneId: number | null = null;
  clonedDisabled = new Set<string>();
  /** Explicit Read-only / Read & write click after a clone overrides the
   *  cloned curation (same precedence rule as the edit-time picker). */
  accessTouchedAfterClone = false;

  /** tool_style is invisible at create: 'merged' unless a clone copied one. */
  toolStyle: ToolStyle = 'merged';

  /* ------------------------------ instance ------------------------------ */
  backendServices: McpBackendService[] = [];
  existingNames = new Set<string>();
  mcpSiblings: McpCloneCandidate[] = [];
  instanceLoaded = false;

  saving = false;

  constructor(
    private activatedRoute: ActivatedRoute,
    private router: Router,
    @Inject(SERVICES_SERVICE_TOKEN) private servicesService: DfBaseCrudService,
    @Inject(SERVICE_TYPE_SERVICE_TOKEN)
    private serviceTypeService: DfBaseCrudService,
    private snackbarService: DfSnackbarService,
    private accessApi: DfMcpAccessApiService
  ) {}

  ngOnInit(): void {
    this.loadInstance();
    this.accessApi.roles().subscribe(roles => {
      this.roles = roles.filter(r => r.isActive !== false);
      this.refresh();
    });
  }

  /**
   * One combined fetch covers everything create needs: the type→group map,
   * the db/file backend services for the picker (same query the shell
   * runs), the full name list for collision checks, and the mcp siblings
   * for the clone menu.
   */
  private loadInstance(): void {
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
        const rows: any[] = services?.resource ?? [];
        this.backendServices = toBackendServices(rows, groupMap);
        this.existingNames = new Set(rows.map(r => r.name).filter(Boolean));
        this.mcpSiblings = rows
          .filter(r => r.type === 'mcp')
          .map(r => ({ id: r.id, name: r.name, label: r.label || r.name }));
        this.instanceLoaded = true;
        this.preselect(rows);
        this.refresh();
      },
      error: () => {
        // The page still works: collisions and the picker degrade, the
        // server enforces name uniqueness on save.
        this.instanceLoaded = true;
      },
    });
  }

  private preselect(rows: Array<{ name: string }>): void {
    const wanted =
      this.activatedRoute.snapshot?.queryParamMap?.get('service') ?? '';
    if (!wanted) return;
    if (!this.backendServices.some(s => s.name === wanted)) {
      if (rows.some(r => r.name === wanted)) this.unsupported = wanted;
      return;
    }
    this.selected.add(wanted);
    if (!this.name && !this.existingNames.has(`${wanted}_mcp`)) {
      this.name = `${wanted}_mcp`;
      this.label = this.labelSuggestion();
    }
    this.prefilled = this.entries();
  }

  /** Recompute what the lists show after a selection, search or load. */
  refresh(): void {
    const dbs = this.backendServices.filter(s => s.kind === 'db');
    const files = this.backendServices.filter(s => s.kind === 'file');
    this.groups = [
      {
        title: 'Databases',
        testid: 'mcp-create-preset-alldb',
        all: dbs,
        shown: dbs.filter(s => this.matches(s)),
      },
      {
        title: 'File storage',
        testid: null,
        all: files,
        shown: files.filter(s => this.matches(s)),
      },
    ].filter(g => g.shown.length > 0);
    this.missing = [...this.selected].filter(
      name => !this.backendServices.some(s => s.name === name)
    );
    this.refreshRoleGaps();
  }

  private refreshRoleGaps(): void {
    const apis = this.backendServices.filter(
      s => s.id != null && this.selected.has(s.name)
    );
    this.roleGaps = {};
    for (const role of this.roles) {
      const specs = specsFor(
        role.rows,
        apis.map(s => s.id as number)
      );
      const gaps = apis.filter(s => specs[s.id as number].level === 'none');
      if (!gaps.length) continue;
      this.roleGaps[role.id] =
        gaps.length === 1
          ? `no access to ${gaps[0].name}`
          : `no access to ${gaps.length} of ${apis.length} APIs`;
    }
  }

  /* ------------------------------ type ------------------------------ */
  setSystem(on: boolean): void {
    this.serverType = on ? 'system_mcp' : 'mcp';
  }

  /* ------------------------------ identity ------------------------------ */
  onNameInput(event: Event): void {
    const el = event.target as HTMLInputElement;
    this.name = el.value
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[^a-z0-9_-]/g, '');
    // Reflect the sanitized value even when Angular sees no binding change.
    el.value = this.name;
    if (!this.labelTouched) this.label = this.labelSuggestion();
  }

  onLabelInput(event: Event): void {
    const el = event.target as HTMLInputElement;
    this.label = el.value;
    // Clearing the label hands it back to the auto-suggestion.
    this.labelTouched = el.value.length > 0;
    if (!this.labelTouched) this.label = this.labelSuggestion();
  }

  onDescriptionInput(event: Event): void {
    this.description = (event.target as HTMLTextAreaElement).value;
  }

  labelSuggestion(): string {
    return this.name
      .split(/[_-]+/)
      .filter(Boolean)
      .map(w => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  get urlPreview(): string {
    return `${window.location.origin}/mcp/${this.name || '…'}`;
  }

  nameTaken(): boolean {
    return this.name !== '' && this.existingNames.has(this.name);
  }

  /* ------------------------------ picker ------------------------------ */
  private matches(s: McpBackendService): boolean {
    const q = this.q.trim().toLowerCase();
    if (!q) return true;
    return (
      s.name.toLowerCase().includes(q) || s.label.toLowerCase().includes(q)
    );
  }

  get searchable(): boolean {
    return this.backendServices.length >= SEARCH_FROM;
  }

  isSelected(name: string): boolean {
    return this.selected.has(name);
  }

  toggle(name: string): void {
    this.selected.has(name)
      ? this.selected.delete(name)
      : this.selected.add(name);
    this.refresh();
  }

  groupAllSelected(group: McpBackendService[]): boolean {
    return group.length > 0 && group.every(s => this.selected.has(s.name));
  }

  groupSomeSelected(group: McpBackendService[]): boolean {
    const n = group.filter(s => this.selected.has(s.name)).length;
    return n > 0 && n < group.length;
  }

  toggleGroup(group: McpBackendService[]): void {
    const all = this.groupAllSelected(group);
    for (const s of group) {
      all ? this.selected.delete(s.name) : this.selected.add(s.name);
    }
    this.refresh();
  }

  /* ------------------------------ callers ------------------------------ */
  toggleRole(id: number): void {
    this.pickedRoles.has(id)
      ? this.pickedRoles.delete(id)
      : this.pickedRoles.add(id);
  }

  readonly trackByName = (_: number, s: McpBackendService): string => s.name;
  readonly trackByTitle = (_: number, g: ApiGroup): string => g.title;
  readonly trackByRole = (_: number, r: McpRole): number => r.id;

  /* ------------------------------ clone ------------------------------ */
  onClonePicked(id: number | null): void {
    this.cloneId = id;
    const sibling = this.mcpSiblings.find(s => s.id === id);
    if (sibling) this.pickClone(sibling);
    else this.cloneApplied = false;
  }

  pickClone(sibling: McpCloneCandidate): void {
    this.servicesService.get<any>(sibling.id).subscribe({
      next: row => {
        const cfg = parseMcpConfig(row?.config);
        // Copy exposure + curation + naming style. Never credentials.
        this.selected = new Set(cfg.exposedServices);
        this.clonedDisabled = new Set(cfg.disabledTools);
        // A null tool_style on the source (legacy column, never set) BEHAVES
        // as prefixed on the daemon, so the behavior-preserving explicit
        // clone value is 'prefixed' — 'merged' would emit differently-shaped
        // tool names than the server the clone claims to copy (§4: names
        // never change without an informed click).
        this.toolStyle = cfg.toolStyle ?? 'prefixed';
        this.cloneApplied = true;
        this.cloneSource = sibling.label || sibling.name;
        this.cloneId = sibling.id;
        this.accessTouchedAfterClone = false;
        this.refresh();
      },
      error: () => {
        this.cloneId = null;
        this.snackbarService.openSnackBar(
          `Could not load ${sibling.name}'s configuration.`,
          'error'
        );
      },
    });
  }

  setAccess(a: McpCreateAccess): void {
    this.access = a;
    this.accessTouchedAfterClone = true;
  }

  /* --------------------- the one simulation path --------------------- */
  /**
   * The disabled_tools set the server would be created with right now.
   * Read-only compiles the write/execute verbs of every selected service;
   * an untouched clone keeps the cloned curation verbatim.
   */
  compiledDisabledTools(): Set<string> {
    if (this.serverType === 'system_mcp') return new Set();
    if (this.cloneApplied && !this.accessTouchedAfterClone) {
      return new Set(this.clonedDisabled);
    }
    if (this.access === 'ro') {
      const out = new Set<string>();
      for (const name of this.selected) {
        const svc = this.backendServices.find(s => s.name === name);
        if (svc) readOnlyKeys(svc).forEach(k => out.add(k));
      }
      return out;
    }
    return new Set();
  }

  draftConfig(): McpConfig {
    const cfg = parseMcpConfig({});
    cfg.exposedServices = [...this.selected];
    cfg.disabledTools = this.compiledDisabledTools();
    cfg.toolStyle = this.toolStyle;
    cfg.lazyMode = 'auto';
    cfg.allowApiKeyAuth = false;
    return cfg;
  }

  breakdown(): EffectiveBreakdown {
    return effectiveTools(this.draftConfig(), this.backendServices);
  }

  consequenceMain(): string {
    if (this.serverType === 'system_mcp') {
      // Derived from the catalog, never hardcoded (§8).
      return `Agents will get the ${SYSTEM_MCP_TOOLS.length} System API admin tools.`;
    }
    const b = this.breakdown();
    if (this.selected.size === 0) {
      return `No API picked: agents get ${b.globalTools} general tools and no data.`;
    }
    const parts: string[] = [];
    if (b.dbServices > 0) {
      // §8 canonical string: the "(shared)" parenthetical only when the
      // emitted names are consolidated — a cloned prefixed style serves
      // per-service tools, so no shared-set claim.
      parts.push(
        b.effectiveStyle === 'merged'
          ? `${b.dbTools} database (shared)`
          : `${b.dbTools} database`
      );
    }
    if (b.fileServices > 0) parts.push(`${b.fileTools} file`);
    parts.push(`${b.globalTools} global`);
    let line = `Agents will get ${b.total} tools: ${parts.join(' · ')}.`;
    if (b.readOnly) line += ' Write tools are off.';
    return line;
  }

  /* ------------------------------ save ------------------------------ */
  canSubmit(): boolean {
    return (
      this.instanceLoaded &&
      !this.saving &&
      this.name.length > 0 &&
      !this.nameTaken()
    );
  }

  submit(): void {
    this.nameBlurred = true;
    if (!this.canSubmit()) return;
    this.saving = true;
    this.saveError = '';
    // camelCase keys — the HTTP case interceptor snake_cases them on the
    // wire, exactly like the legacy editor's form payload. OAuth fields are
    // deliberately absent: the backend seeds client id/secret itself.
    const config =
      this.serverType === 'mcp'
        ? {
            exposedServices: [...this.selected],
            disabledTools: [...this.compiledDisabledTools()].sort(),
            toolStyle: this.toolStyle,
            lazyMode: 'auto',
            allowApiKeyAuth: false,
            // Read-only is compiled into disabled_tools above, so writes stay
            // re-enableable per tool; the server-wide switch lives in Settings.
            allowWrites: true,
            requireRoleAccess: this.who === 'roles',
          }
        : { requireRoleAccess: this.who === 'roles' };
    this.servicesService
      .create<GenericCreateResponse>(
        {
          resource: [
            {
              name: this.name,
              label: this.label || this.name,
              description: this.description,
              isActive: true,
              type: this.serverType,
              config,
            },
          ],
        },
        { errorHandling: 'toast-off' }
      )
      .subscribe({
        next: res => {
          const newId = res?.resource?.[0]?.id;
          if (newId == null) return this.finish(null);
          this.grantRoles(newId);
        },
        error: err => {
          this.saving = false;
          this.saveError = normalizeError(err).message;
        },
      });
  }

  /** Lets the picked roles connect. The server exists by now, so a failure here
   *  is reported and never blocks the way to its page. */
  private grantRoles(id: number): void {
    const picked =
      this.who === 'roles'
        ? this.roles.filter(r => this.pickedRoles.has(r.id))
        : [];
    if (!picked.length) return this.finish(id);
    forkJoin(
      picked.map(role =>
        this.accessApi
          .patchRoleAccess(role.id, serverGrantRows(id, role.rows))
          .pipe(catchError(() => of(role)))
      )
    ).subscribe(results => {
      const failed = picked.filter(role => results.includes(role));
      if (failed.length) {
        this.snackbarService.openSnackBar(
          `Server created, but ${failed.map(r => r.name).join(', ')} cannot connect yet. Grant access under Tools.`,
          'error'
        );
      }
      this.finish(id);
    });
  }

  private finish(id: number | null): void {
    this.saving = false;
    this.createdOk = true;
    this.router.navigate(
      id == null ? ['../'] : ['../', id],
      id == null
        ? { relativeTo: this.activatedRoute }
        : { relativeTo: this.activatedRoute, queryParams: { created: 1 } }
    );
  }

  createApi(): void {
    this.router.navigate([
      ROUTES.API_CONNECTIONS,
      ROUTES.API_TYPES,
      ROUTES.DATABASE,
      ROUTES.CREATE,
    ]);
  }

  cancel(): void {
    this.router.navigate(['../'], { relativeTo: this.activatedRoute });
  }
}
