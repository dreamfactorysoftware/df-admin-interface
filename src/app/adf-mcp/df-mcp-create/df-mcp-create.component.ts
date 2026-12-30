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
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoPipe } from '@ngneat/transloco';
import {
  Observable,
  catchError,
  forkJoin,
  map,
  of,
  switchMap,
  take,
  throwError,
} from 'rxjs';
import { describeAccess } from 'src/app/shared/access/access-words';
import { freeName, grantRows } from 'src/app/shared/access/give-access.logic';
import { DfAlertComponent } from 'src/app/shared/components/df-alert/df-alert.component';
import { DfDisclosureComponent } from 'src/app/shared/components/df-disclosure/df-disclosure.component';
import {
  SERVICES_SERVICE_TOKEN,
  SERVICE_TYPE_SERVICE_TOKEN,
} from 'src/app/shared/constants/tokens';
import { DfBaseCrudService } from 'src/app/shared/services/df-base-crud.service';
import {
  DfRealValuesService,
  RealValues,
  Values,
  maskedFor,
} from 'src/app/shared/access/df-real-values.service';
import { DfValuesChoiceComponent } from 'src/app/shared/access/df-values-choice.component';
import { DfServerAddressService } from 'src/app/shared/access/df-server-address.service';
import { DfSnackbarService } from 'src/app/shared/services/df-snackbar.service';
import {
  GenericCreateResponse,
  GenericListResponse,
} from 'src/app/shared/types/generic-http';
import { ROUTES } from 'src/app/shared/types/routes';
import { TranslatableText } from 'src/app/shared/utilities/access-usage';
import { normalizeError } from 'src/app/shared/utilities/app-error';
import { systemMcpTools } from '../../adf-services/df-service-details/system-mcp-tools';
import {
  CHATGPT_TOOLS,
  McpClientId,
  clientName,
  firstClient,
  goesTo,
  ownModel,
  rememberClient,
  rememberModelHere,
} from '../mcp-client-choice';
import { DfMcpClientChoiceComponent } from '../df-mcp-client-choice.component';
import { DfMcpPersonalComponent } from '../df-mcp-personal.component';
import { serverGrantRows } from '../mcp-access';
import {
  McpContextService,
  PersonalTable,
  personalIn,
} from '../mcp-context.service';
import { McpPaidService } from '../mcp-paid.service';
import {
  ADMIN_ROWS,
  reachOf,
  adminSentence,
  AgentReach,
  reachSentence,
  rowsThroughServer,
  toAccessRows,
} from '../mcp-reach';
import {
  ApprovedMeanings,
  McpServerApiService,
} from '../mcp-server-api.service';
import { DfUserDataService } from 'src/app/shared/services/df-user-data.service';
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

/** More tables than this open only when asked. */
const TABLES_AT_A_GLANCE = 15;

/** No role has this id, so it has no exception yet. */
const NEW_ROLE = 0;

/** Hours a key can work, as many as the server takes. */
const KEY_LIVES = [0, 1, 4, 8, 24];

/** Of the tools an agent will get, so many are named. */
const MOST_NAMES = 24;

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
    MatRadioModule,
    MatSelectModule,
    DfAlertComponent,
    DfDisclosureComponent,
    DfMcpClientChoiceComponent,
    DfMcpPersonalComponent,
    DfValuesChoiceComponent,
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
  /** A System API server only prepares changes; null where the server does not
   *  have the setting. */
  draftsOnly: boolean | null = null;
  private draftsAsked = false;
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

  /** A role that is created along with the server: chosen to begin with. */
  newRole = true;
  newRoleName = '';
  private newRoleNamed = false;
  private newRoleChosen = false;
  newRoleKey = true;
  /** Hours the key works; 0: until somebody stops it. */
  keyHours = 0;
  readonly keyLives = KEY_LIVES;
  /** This server has keys that end by themselves. */
  keysEnd = false;
  /** Tables with personal data stay closed for it. */
  get leaveOutPersonal(): boolean {
    return this.leavesOut ?? !(this.newKeysMasked || this.wouldReadNothing);
  }
  /** What somebody chose. */
  private leavesOut: boolean | null = null;
  /** What it gets of personal data it reads. */
  newRoleValues: Values = 'masked';
  /** "api/table" -> open for the new role or not, where somebody decided. */
  private decided = new Map<string, boolean>();
  /** Databases whose tables were opened or closed by hand. */
  private byHand = new Map<string, boolean>();

  /* ------------------------------ the client ------------------------------ */
  /** Null until somebody picks one. */
  private picked: McpClientId | null = null;
  get client(): McpClientId {
    return this.picked ?? firstClient(this.origin);
  }
  get origin(): string {
    return this.address.origin();
  }
  /** Somebody said that the model runs in this network. */
  modelHere = false;
  /** Something can be read, so it goes somewhere. */
  private readable = false;
  get goes() {
    return this.readable ? goesTo(this.client, this.modelHere) : null;
  }
  /** "Claude can read 3 tables…"; empty until the tables are known. */
  reach = '';
  /** The same for whoever signs in as an administrator, where it differs. */
  adminReach = '';
  personal: PersonalTable[] = [];
  masked: boolean | null = null;
  /** Whom `masked` is about. */
  subject = '';
  private values: RealValues | null = null;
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

  /** Null while unknown, and from a server that does not say. */
  meanings: ApprovedMeanings | null = null;
  private meaningsOf = '';
  private meaningsPicked: boolean | null = null;
  get passOn(): boolean {
    return !!this.meanings && (this.meaningsPicked ?? this.meanings.preset);
  }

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
    private contexts: McpContextService,
    private paid: McpPaidService,
    private address: DfServerAddressService,
    private realValues: DfRealValuesService,
    private serverApi: McpServerApiService,
    private user: DfUserDataService
  ) {}

  ngOnInit(): void {
    // The client to begin with depends on it.
    this.address.load().subscribe(() => this.describe());
    this.loadInstance();
    this.realValues.read(true).subscribe(values => {
      this.values = values;
      this.describe();
    });
    this.accessApi.keysEnd().subscribe(can => (this.keysEnd = can));
    this.accessApi.roles().subscribe(roles => {
      this.roles = roles.filter(r => r.isActive !== false);
      this.preselectRole();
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
    this.preselectRole();
    this.suggestName();
    this.prefilled = this.entries();
  }

  /** A role that comes along takes the place of a new one. */
  private preselectRole(): void {
    const role = Number(
      this.activatedRoute.snapshot?.queryParamMap?.get('role')
    );
    if (!this.selected.size || !this.roles.some(({ id }) => id === role)) {
      return;
    }
    this.pickedRoles.add(role);
    this.newRole = false;
    // The role was made together with a key.
    this.allowKeys = true;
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
    this.countMeanings();
    this.describe();
  }

  /** Explained columns and terms are of no use if the agent never gets them. */
  private countMeanings(): void {
    const databases = this.apis()
      .filter(s => s.kind === 'db')
      .map(s => s.name);
    const wanted = databases.join(',');
    if (wanted === this.meaningsOf) return;
    this.meaningsOf = wanted;
    this.meanings = null;
    if (!wanted) return;
    this.serverApi.approvedMeanings(databases).subscribe(found => {
      if (wanted === this.meaningsOf) this.meanings = found;
    });
  }

  setPassOn(on: boolean): void {
    this.meaningsPicked = on;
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

  /** Their tables are not listed, as asking them can cost money. */
  private unasked: string[] = [];

  /** Tables and personal data of an API, read once when it is first picked. */
  private lookBehind(): void {
    const fresh = this.apis().filter(
      s => s.kind === 'db' && !this.asked.has(s.name)
    );
    if (!fresh.length) return;
    fresh.forEach(s => this.asked.add(s.name));
    forkJoin({
      tables: this.contexts.tables(fresh),
      personal: this.contexts.personal(fresh),
    }).subscribe(({ tables, personal }) => {
      tables.forEach((names, api) => this.tables.set(api, names));
      this.unasked.push(
        ...fresh
          .filter(api => !tables.get(api.name) && this.paid.asksFirst(api))
          .map(({ name }) => name)
      );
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
    // Unlisted tables cannot be told apart, so none of them is opened.
    if (!all) return this.personalIn(api.name).size ? [] : null;
    const open = all.filter(table => this.isOpenTable(api.name, table));
    return open.length === all.length ? null : open;
  }

  /* ------------------------------ its tables ------------------------------ */
  /** The tables of a picked database, once they are known. */
  tablesOf(api: McpBackendService): string[] {
    return this.selected.has(api.name) ? (this.tables.get(api.name) ?? []) : [];
  }

  private personalIn(api: string): Set<string> {
    return new Set(
      this.allPersonal.filter(p => p.api === api).map(p => p.table)
    );
  }

  /** What makes a table personal: "full_name, birth_date". */
  personalColumns(api: string, table: string): string {
    return (
      this.allPersonal
        .find(p => p.api === api && p.table === table)
        ?.columns.join(', ') ?? ''
    );
  }

  /** How many tables the new role reads. */
  openLabel(api: McpBackendService): string {
    const all = this.tablesOf(api);
    const open = all.filter(t => this.isOpenTable(api.name, t)).length;
    return `${open} of ${all.length} ${all.length === 1 ? 'table' : 'tables'}`;
  }

  /** "4 tables, 2 with personal data" */
  tablesLabel(api: McpBackendService): string {
    const all = this.tablesOf(api);
    const personal = all.filter(t => this.personalIn(api.name).has(t)).length;
    const count = `${all.length} ${all.length === 1 ? 'table' : 'tables'}`;
    return personal ? `${count}, ${personal} with personal data` : count;
  }

  isOpened(api: McpBackendService): boolean {
    const { length } = this.tablesOf(api);
    return (
      this.newRoleOn &&
      length > 0 &&
      (this.byHand.get(api.name) ?? length <= TABLES_AT_A_GLANCE)
    );
  }

  toggleTables(api: McpBackendService): void {
    this.byHand.set(api.name, !this.isOpened(api));
  }

  /** There is something for it to read. */
  get newRoleFits(): boolean {
    return this.serverType === 'mcp' && this.selected.size > 0;
  }

  get newRoleOn(): boolean {
    return this.who === 'roles' && this.newRole && this.newRoleFits;
  }

  get keysAllowed(): boolean {
    return this.allowKeys || (this.newRoleOn && this.newRoleKey);
  }

  /** New roles get real values here, and this one reads some. */
  get asksValues(): boolean {
    return (
      this.newRoleOn &&
      !!this.values?.byCaller &&
      this.values.newKeys === 'real' &&
      this.personalHere.some(({ api, table }) => this.isOpenTable(api, table))
    );
  }

  get canGrant(): boolean {
    return !!this.values?.canGrant;
  }

  setValues(values: Values): void {
    this.newRoleValues = values;
    this.describe();
  }

  /** Until its tables are known, nobody can say what the new role reads. */
  get reading(): boolean {
    return (
      this.newRoleOn &&
      this.apis().some(s => s.kind === 'db' && !this.tables.has(s.name))
    );
  }

  /** Masked, they can stay in. */
  private get newKeysMasked(): boolean {
    return this.values?.newKeys === 'masked';
  }

  /** Every table that was picked holds personal data, and this server can mask
   *  it for the new role. */
  private get wouldReadNothing(): boolean {
    const apis = this.apis();
    return (
      !!this.values?.byCaller &&
      apis.length > 0 &&
      apis.every(({ name }) => {
        const personal = this.personalIn(name);
        const tables = this.tables.get(name);
        return !!tables?.length && tables.every(table => personal.has(table));
      })
    );
  }

  /** So many of the tables with personal data are in all the same. */
  get personalOpen(): number {
    return this.personalHere.filter(({ api, table }) =>
      this.isOpenTable(api, table)
    ).length;
  }

  isOpenTable(api: string, table: string): boolean {
    return (
      this.decided.get(`${api}/${table}`) ??
      !(this.leaveOutPersonal && this.personalIn(api).has(table))
    );
  }

  setTable(api: string, table: string, open: boolean): void {
    this.decided.set(`${api}/${table}`, open);
    this.describe();
  }

  setLeaveOut(on: boolean): void {
    this.leavesOut = on;
    for (const { api, table } of this.personalHere) {
      this.decided.delete(`${api}/${table}`);
    }
    this.describe();
  }

  /** The client by name; the button says what the page is called. */
  get connectLabel(): string {
    const name =
      this.client === 'json' ? 'your agent' : clientName(this.client);
    const values =
      !this.reach || !this.personal.length || this.masked === null
        ? ''
        : this.masked
          ? ', masked'
          : ', real values';
    return `Connect ${name}${values}`;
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
      this.reach = this.adminReach = '';
      this.personal = [];
      return;
    }
    const picked =
      this.who === 'roles'
        ? this.roles.filter(r => this.pickedRoles.has(r.id))
        : [];
    const choices = [
      ...(this.newRoleOn
        ? [
            {
              id: NEW_ROLE,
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
      ...picked.map(r => ({
        id: r.id,
        name: r.name,
        rows: toAccessRows(r.rows, names),
      })),
    ];
    const reaches = choices.map(c => ({
      name: c.name,
      reach: reachOf(cfg, apis, c.rows, this.tables, this.unasked),
    }));
    const masked = (choices.length ? choices.map(c => c.id) : [null]).map(id =>
      id === NEW_ROLE && this.asksValues
        ? this.newRoleValues === 'masked'
        : maskedFor(
            this.values,
            id === null ? { admin: null, ai: true } : { role: id, ai: true }
          )
    );
    this.masked = masked.every(is => is === masked[0]) ? masked[0] : null;
    const client = clientName(this.client);
    this.subject = reaches.length
      ? client
      : `${client}, signed in by an administrator,`;
    const admin = reachOf(cfg, apis, ADMIN_ROWS, this.tables, this.unasked);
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
      : reachSentence(this.subject, admin);
    this.readable = (
      reaches.length ? reaches.map(({ reach }) => reach) : [admin]
    ).some(({ apis }) => apis.some(({ reached }) => reached));
    const gets = (reach: AgentReach) => reachSentence('It', reach);
    const real =
      maskedFor(this.values, { admin: null, ai: true }) === false &&
      personalIn(admin, this.allPersonal).length > 0;
    this.adminReach =
      reaches.length &&
      (reaches.some(({ reach }) => gets(reach) !== gets(admin)) ||
        (real && masked.some(is => is)))
        ? adminSentence(admin, { real })
        : '';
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
          `${base}, read-only`,
          new Set(this.roles.map(r => r.name.toLowerCase()))
        )
      : '';
  }

  setClient(id: McpClientId): void {
    this.picked = id;
    this.describe();
  }

  setNewRole(on: boolean): void {
    this.newRoleChosen = true;
    this.newRole = on;
    this.describe();
  }

  setNewRoleName(name: string): void {
    this.newRoleName = name;
    this.newRoleNamed = !!name.trim();
  }

  /* ------------------------------ type ------------------------------ */
  setSystem(on: boolean): void {
    this.serverType = on ? 'system_mcp' : 'mcp';
    if (!on || this.draftsAsked) return;
    this.draftsAsked = true;
    this.serverApi
      .knowsDraftsOnly()
      .subscribe(knows => (this.draftsOnly = knows ? false : null));
  }

  /* ------------------------------ identity ------------------------------ */
  onNameInput(event: Event): void {
    const el = event.target as HTMLInputElement;
    this.nameByHand = el.value.length > 0;
    this.name = el.value
      .toLowerCase()
      .replace(/\s+/g, '_')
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
    return `${this.origin}/mcp/${this.name || '…'}`;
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
    // One of these is enough, unless somebody wants a new one as well.
    if (!this.newRoleChosen) this.newRole = !this.pickedRoles.size;
    this.describe();
  }

  readonly trackByName = (_: number, s: McpBackendService): string => s.name;
  readonly trackByTable = (_: number, table: string): string => table;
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
   * an untouched clone keeps the cloned curation, but for what only ChatGPT
   * asks for.
   */
  compiledDisabledTools(): Set<string> {
    if (this.serverType === 'system_mcp') return new Set();
    const chatGpt = this.client === 'chatgpt';
    if (this.cloneApplied && !this.accessTouchedAfterClone) {
      return new Set(
        [...this.clonedDisabled].filter(
          tool => !chatGpt || !CHATGPT_TOOLS.includes(tool)
        )
      );
    }
    const out = new Set<string>(chatGpt ? [] : CHATGPT_TOOLS);
    if (this.access === 'ro') {
      for (const name of this.selected) {
        const svc = this.backendServices.find(s => s.name === name);
        if (svc) readOnlyKeys(svc).forEach(k => out.add(k));
      }
    }
    return out;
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
    cfg.semanticCatalog = this.passOn;
    cfg.allowApiKeyAuth = false;
    return cfg;
  }

  breakdown(): EffectiveBreakdown {
    return effectiveTools(this.draftConfig(), this.backendServices);
  }

  /** What agents will see the tools called; a long list ends with a number. */
  toolNames(): { names: string[]; more: number } {
    const all =
      this.serverType === 'system_mcp'
        ? systemMcpTools(this.draftsOnly).map(({ name }) => name)
        : this.breakdown().names;
    const names = all.length > MOST_NAMES ? all.slice(0, MOST_NAMES) : all;
    return { names, more: all.length - names.length };
  }

  consequenceMain(): string {
    if (this.serverType === 'system_mcp') {
      // Derived from the catalog, never hardcoded (§8).
      return `Agents will get the ${systemMcpTools(this.draftsOnly).length} System API admin tools.`;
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
      !this.reading &&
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
            allowApiKeyAuth: this.keysAllowed,
            allowWrites: this.allowWrites(),
            requireRoleAccess: this.who === 'roles',
            ...(this.meanings ? { semanticCatalog: this.passOn } : {}),
          }
        : {
            requireRoleAccess: this.who === 'roles',
            ...(this.draftsOnly !== null && { draftsOnly: this.draftsOnly }),
          };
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
    if (this.newRoleOn) steps.push(this.makeRole(id));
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
    const rows = this.newRoleRows(serverId);
    const mask = this.asksValues && this.newRoleValues === 'masked';
    return this.accessApi
      .createRole(
        name,
        `Reads through the MCP server ${this.label || this.name}`,
        rows as unknown as Array<Record<string, unknown>>
      )
      .pipe(
        switchMap(roleId =>
          // Before there is a key that could read anything.
          (mask ? this.realValues.maskRole(roleId) : of(null)).pipe(
            switchMap(() =>
              this.newRoleKey
                ? this.makeKey(name, roleId).pipe(
                    map(() => null),
                    catchError(() => of(`${name} has no key yet.`))
                  )
                : of(null)
            ),
            catchError(() =>
              of(
                `${name} could not be covered, so it has no key yet. Its values are set under Data masking.`
              )
            )
          )
        ),
        catchError(() => of(`the role ${name} could not be created.`))
      );
  }

  private makeKey(name: string, roleId: number): Observable<unknown> {
    if (!this.keysEnd || !this.keyHours) {
      return this.accessApi.createAppKey(name, roleId);
    }
    return this.user.userData$.pipe(
      take(1),
      switchMap(user =>
        user
          ? this.accessApi.createEndingKey(name, roleId, this.keyHours, user.id)
          : throwError(() => new Error('no session'))
      )
    );
  }

  private finish(id: number | null): void {
    this.saving = false;
    this.createdOk = true;
    rememberClient(this.name, this.client);
    rememberModelHere(this.name, this.modelHere && ownModel(this.client));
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
