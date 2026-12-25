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
import { Observable, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { describeAccess } from 'src/app/shared/access/access-words';
import { freeName, grantRows } from 'src/app/shared/access/give-access.logic';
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
import { TranslatableText } from 'src/app/shared/utilities/access-usage';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { SYSTEM_MCP_TOOLS } from '../../adf-services/df-service-details/system-mcp-tools';
import {
  MCP_CLIENTS,
  McpClientId,
  clientName,
  rememberClient,
} from '../df-mcp-connect/df-mcp-connect.component';
import { DfMcpPersonalComponent } from '../df-mcp-personal.component';
import { serverGrantRows } from '../mcp-access';
import { McpAgentApiService } from '../mcp-agent-api.service';
import {
  McpContextService,
  PersonalTable,
  personalIn,
} from '../mcp-context.service';
import {
  ADMIN_ROWS,
  reachOf,
  reachSentence,
  rowsThroughServer,
  toAccessRows,
} from '../mcp-reach';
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

/** What a role can do on one picked API; `api` is empty when there is one. */
interface RoleDoes {
  api: string;
  words: TranslatableText;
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
    DfMcpPersonalComponent,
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
  /** Role id -> what it can do on the selected APIs, through this server. */
  roleDoes: Record<number, RoleDoes[]> = {};
  /** Clients may bring an API key instead of signing in. */
  allowKeys = false;

  /** A role that is created along with the server. */
  newRole = false;
  newRoleName = '';
  private newRoleNamed = false;
  newRoleKey = true;
  /** Tables with personal data stay closed for it. */
  leaveOutPersonal = true;

  /* ------------------------------ the client ------------------------------ */
  readonly clients = MCP_CLIENTS;
  client: McpClientId = 'claude';
  /** "Claude can read 3 tables…"; empty until the tables are known. */
  reach = '';
  personal: PersonalTable[] = [];
  maskingOn: boolean | null = null;
  private tables = new Map<string, string[] | null>();
  private asked = new Set<string>();
  private allPersonal: PersonalTable[] = [];
  private nameByHand = false;

  /** Clone state: curation copied from a sibling — never credentials. */
  cloneApplied = false;
  private clonedWrites = true;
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
    private accessApi: DfMcpAccessApiService,
    private agentApi: McpAgentApiService,
    private contexts: McpContextService
  ) {}

  ngOnInit(): void {
    this.loadInstance();
    this.agentApi.maskingOn().subscribe(on => {
      this.maskingOn = on;
      // Masked, they can stay in.
      if (on) this.leaveOutPersonal = false;
      this.describe();
    });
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
    const role = Number(
      this.activatedRoute.snapshot?.queryParamMap?.get('role')
    );
    if (this.roles.some(({ id }) => id === role)) {
      this.pickedRoles.add(role);
      // The role was made together with a key.
      this.allowKeys = true;
    }
    this.suggestName();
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
    this.lookBehind();
    this.describe();
  }

  /** The first API names the server until somebody types a name. */
  private suggestName(): void {
    if (this.nameByHand) return;
    const [first] = this.selected;
    const wanted = first ? `${first}_mcp` : '';
    if (this.existingNames.has(wanted)) return;
    this.name = wanted;
    if (!this.labelTouched) this.label = this.labelSuggestion();
  }

  /** The picked APIs, as far as they are on this instance. */
  private apis(): McpBackendService[] {
    return this.backendServices.filter(s => this.selected.has(s.name));
  }

  /** Tables and personal data of an API, read once when it is first picked. */
  private lookBehind(): void {
    const fresh = this.apis().filter(
      s => s.kind === 'db' && !this.asked.has(s.name)
    );
    if (!fresh.length) return;
    fresh.forEach(s => this.asked.add(s.name));
    forkJoin({
      tables: this.agentApi.tables(fresh.map(s => s.name)),
      personal: this.contexts.personal(fresh),
    }).subscribe(({ tables, personal }) => {
      tables.forEach((names, api) => this.tables.set(api, names));
      this.allPersonal = [...this.allPersonal, ...personal];
      this.describe();
    });
  }

  /** Personal tables of the picked APIs, whoever may read them. */
  get personalHere(): PersonalTable[] {
    return this.allPersonal.filter(p => this.selected.has(p.api));
  }

  /** The tables the new role gets; null = all of them, later ones too. */
  private newRoleTables(api: McpBackendService): string[] | null {
    const all = this.tables.get(api.name);
    if (!this.leaveOutPersonal) return null;
    const closed = new Set(
      this.allPersonal.filter(p => p.api === api.name).map(p => p.table)
    );
    // Unlisted tables cannot be told apart, so none of them is opened.
    return closed.size ? (all ?? []).filter(t => !closed.has(t)) : null;
  }

  private newRoleRows(serverId: number | null) {
    return this.apis()
      .filter(api => api.id != null)
      .flatMap((api, i) => {
        const tables = this.newRoleTables(api);
        const whole = tables === null;
        return grantRows({
          serviceId: api.id as number,
          hasTables: api.kind === 'db',
          level: 'read',
          tables: tables ?? [],
          everyTable: whole,
          parts: whole
            ? { schema: 'read', proc: 'read', func: 'read' }
            : { schema: 'none', proc: 'none', func: 'none' },
          agent: true,
          mcpServerId: i === 0 ? serverId : null,
        });
      });
  }

  /** What each role, and whoever connects first, can do with this choice. */
  describe(): void {
    const apis = this.apis();
    const cfg = this.draftConfig();
    const names = new Map(apis.map(s => [s.id as number, s.name]));
    this.roleDoes = {};
    if (apis.length) {
      for (const role of this.roles) {
        const rows = toAccessRows(role.rows, names);
        this.roleDoes[role.id] = apis.map(api => ({
          api: apis.length > 1 ? api.label || api.name : '',
          words: describeAccess(
            rowsThroughServer(rows, cfg, api),
            api.name,
            this.tables.get(api.name) ?? []
          ),
        }));
      }
    }
    if (!this.newRoleNamed) this.newRoleName = this.freeRoleName();

    const known = apis.every(s => s.kind !== 'db' || this.tables.has(s.name));
    if (this.serverType === 'system_mcp' || !apis.length || !known) {
      this.reach = '';
      this.personal = [];
      return;
    }
    const picked =
      this.who === 'roles'
        ? this.roles.filter(r => this.pickedRoles.has(r.id))
        : [];
    const choices = [
      ...(this.who === 'roles' && this.newRole
        ? [
            {
              name: this.newRoleName,
              rows: this.newRoleRows(null).map(r => ({
                service: names.get(r.service_id) ?? null,
                component: r.component,
                verbMask: r.verb_mask,
                requestorMask: r.requestor_mask,
              })),
            },
          ]
        : []),
      ...picked.map(r => ({ name: r.name, rows: toAccessRows(r.rows, names) })),
    ];
    const reaches = choices.map(c => ({
      name: c.name,
      reach: reachOf(cfg, apis, c.rows, this.tables),
    }));
    const client = clientName(this.client);
    const admin = reachOf(cfg, apis, ADMIN_ROWS, this.tables);
    this.reach = reaches.length
      ? reaches
          .slice(0, 3)
          .map(({ name, reach }) =>
            reachSentence(
              reaches.length > 1 ? `${client} as ${name}` : client,
              reach
            )
          )
          .join('\n')
      : reachSentence(`${client}, signed in by an administrator,`, admin);
    this.personal = this.allPersonal.filter(p =>
      (reaches.length ? reaches.map(r => r.reach) : [admin]).some(
        reach => personalIn(reach, [p]).length
      )
    );
  }

  private freeRoleName(): string {
    const base = this.label || this.labelSuggestion();
    return base
      ? freeName(
          `${base} reader`,
          new Set(this.roles.map(r => r.name.toLowerCase()))
        )
      : '';
  }

  setClient(id: McpClientId): void {
    this.client = id;
    this.describe();
  }

  setNewRole(on: boolean): void {
    this.newRole = on;
    if (on && this.newRoleKey) this.allowKeys = true;
    this.describe();
  }

  setNewRoleName(name: string): void {
    this.newRoleName = name;
    this.newRoleNamed = !!name.trim();
  }

  setNewRoleKey(on: boolean): void {
    this.newRoleKey = on;
    if (on) this.allowKeys = true;
  }

  /* ------------------------------ type ------------------------------ */
  setSystem(on: boolean): void {
    this.serverType = on ? 'system_mcp' : 'mcp';
  }

  /* ------------------------------ identity ------------------------------ */
  onNameInput(event: Event): void {
    const el = event.target as HTMLInputElement;
    this.nameByHand = el.value.length > 0;
    this.name = el.value
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[^a-z0-9_-]/g, '');
    // Reflect the sanitized value even when Angular sees no binding change.
    el.value = this.name;
    if (!this.labelTouched) this.label = this.labelSuggestion();
    this.describe();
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
      .map(w =>
        w === 'mcp' || w === 'api'
          ? w.toUpperCase()
          : w.charAt(0).toUpperCase() + w.slice(1)
      )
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
    this.suggestName();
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
    this.suggestName();
    this.refresh();
  }

  /* ------------------------------ callers ------------------------------ */
  toggleRole(id: number): void {
    this.pickedRoles.has(id)
      ? this.pickedRoles.delete(id)
      : this.pickedRoles.add(id);
    this.describe();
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
        this.clonedWrites = cfg.allowWrites !== false;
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
    this.describe();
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

  /** Read-only holds for the whole server, so a tool or API that is added later
   *  cannot write either. */
  allowWrites(): boolean {
    return this.cloneApplied && !this.accessTouchedAfterClone
      ? this.clonedWrites
      : this.access === 'rw';
  }

  draftConfig(): McpConfig {
    const cfg = parseMcpConfig({});
    cfg.exposedServices = [...this.selected];
    cfg.disabledTools = this.compiledDisabledTools();
    cfg.allowWrites = this.allowWrites();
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
            allowApiKeyAuth: this.allowKeys,
            allowWrites: this.allowWrites(),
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

  /** Lets the picked roles connect and makes the new one. The server exists by now, so a failure here
   *  is reported and never blocks the way to its page. */
  private grantRoles(id: number): void {
    const picked =
      this.who === 'roles'
        ? this.roles.filter(r => this.pickedRoles.has(r.id))
        : [];
    const steps: Array<Observable<string | null>> = picked.map(role =>
      this.accessApi
        .patchRoleAccess(role.id, serverGrantRows(id, role.rows))
        .pipe(
          map(() => null),
          catchError(() =>
            of(`${role.name} cannot connect yet. Grant access under Tools.`)
          )
        )
    );
    if (this.who === 'roles' && this.newRole) steps.push(this.makeRole(id));
    if (!steps.length) return this.finish(id);
    forkJoin(steps).subscribe(results => {
      const failed = results.filter(problem => !!problem);
      if (failed.length) {
        this.snackbarService.openSnackBar(
          `Server created, but ${failed.join(' ')}`,
          'error'
        );
      }
      this.finish(id);
    });
  }

  /** Resolves to what went wrong, if anything did. */
  private makeRole(serverId: number): Observable<string | null> {
    const name = this.newRoleName.trim() || this.freeRoleName();
    // Without an API there is still the server itself to reach.
    const rows = this.selected.size
      ? this.newRoleRows(serverId)
      : serverGrantRows(serverId, []);
    return this.accessApi
      .createRole(
        name,
        `Reads through the MCP server ${this.label || this.name}`,
        rows as unknown as Array<Record<string, unknown>>
      )
      .pipe(
        switchMap(roleId =>
          this.newRoleKey
            ? this.accessApi.createAppKey(name, roleId).pipe(
                map(() => null),
                catchError(() => of(`${name} has no key yet.`))
              )
            : of(null)
        ),
        catchError(() => of(`the role ${name} could not be created.`))
      );
  }

  private finish(id: number | null): void {
    this.saving = false;
    this.createdOk = true;
    rememberClient(this.name, this.client);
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
